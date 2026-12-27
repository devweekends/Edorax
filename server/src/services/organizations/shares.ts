import { randomBytes } from "node:crypto";
import type { SessionUser } from "../../types/auth.js";
import { prisma } from "../../db/prisma.js";
import { ConflictError, NotFoundError, UnprocessableError } from "../../utils/errors.js";
import { env } from "../../config/env.js";
import { getPolarClient } from "../payments/polar.js";
import { requireOrganizationAdmin } from "./members.js";
import { recordOrganizationEvent } from "./audit.js";

// Organization-to-organization course sharing. The owner shares a course by the other organization's
// share ID, free or at a per-seat price. The recipient accepts (paying first when it is paid) and then
// assigns the seats to its own members and classes from its normal seat manager.

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newShareCode = () => `ORG-${Array.from(randomBytes(8), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("")}`;

/** This organization's share ID, created the first time an admin asks for it. */
export async function getShareCode(user: SessionUser, organizationId: string): Promise<{ shareCode: string }> {
  await requireOrganizationAdmin(user, organizationId);
  const current = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { shareCode: true } });
  if (current.shareCode) return { shareCode: current.shareCode };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const updated = await prisma.organization.update({ where: { id: organizationId }, data: { shareCode: newShareCode() }, select: { shareCode: true } });
      return { shareCode: updated.shareCode! };
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002") throw error;
    }
  }
  throw new ConflictError("Could not create a share ID. Try again.");
}

export async function createShare(user: SessionUser, organizationId: string, input: { courseId: string; recipientShareCode: string; seats: number; pricingType: "FREE" | "PAID"; priceCents: number; currency: string }) {
  await requireOrganizationAdmin(user, organizationId);
  const [course, recipient] = await Promise.all([
    prisma.course.findFirst({ where: { id: input.courseId, organizationId, status: "PUBLISHED" }, select: { id: true, title: true } }),
    prisma.organization.findUnique({ where: { shareCode: input.recipientShareCode.trim().toUpperCase() }, select: { id: true, name: true } }),
  ]);
  if (!course) throw new NotFoundError("Only a published course your organization owns can be shared.");
  if (!recipient) throw new NotFoundError("No organization uses that share ID.");
  if (recipient.id === organizationId) throw new UnprocessableError("Enter another organization's share ID, not your own.");
  const duplicate = await prisma.organizationCourseShare.findFirst({ where: { courseId: course.id, toOrganizationId: recipient.id, status: "PENDING" }, select: { id: true } });
  if (duplicate) throw new ConflictError("This course already has a pending share with that organization.");
  const share = await prisma.organizationCourseShare.create({ data: {
    courseId: course.id, fromOrganizationId: organizationId, toOrganizationId: recipient.id, seats: input.seats,
    pricingType: input.pricingType, priceCents: input.pricingType === "PAID" ? input.priceCents : 0, currency: input.currency.toUpperCase(), createdById: user.id,
  } });
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "share.created", summary: `Shared ${course.title} (${input.seats} seats, ${input.pricingType.toLowerCase()}) with ${recipient.name}.`, metadata: { shareId: share.id, courseId: course.id, toOrganizationId: recipient.id } });
  return share;
}

/** Share several courses with one organization on the same terms. Each course succeeds or fails on its own. */
export async function createSharesBulk(user: SessionUser, organizationId: string, input: Omit<Parameters<typeof createShare>[2], "courseId"> & { courseIds: string[] }) {
  await requireOrganizationAdmin(user, organizationId);
  const { courseIds, ...terms } = input;
  const created: string[] = [];
  const failed: Array<{ courseId: string; message: string }> = [];
  for (const courseId of [...new Set(courseIds)]) {
    try { await createShare(user, organizationId, { ...terms, courseId }); created.push(courseId); }
    catch (error) { failed.push({ courseId, message: error instanceof Error ? error.message : "Could not share this course." }); }
  }
  return { created, failed };
}

export async function listShares(user: SessionUser, organizationId: string) {
  await requireOrganizationAdmin(user, organizationId);
  const select = { id: true, seats: true, pricingType: true, priceCents: true, currency: true, status: true, createdAt: true, respondedAt: true, course: { select: { id: true, title: true } } } as const;
  const [sent, received] = await Promise.all([
    prisma.organizationCourseShare.findMany({ where: { fromOrganizationId: organizationId }, orderBy: { createdAt: "desc" }, select: { ...select, toOrganization: { select: { name: true } } } }),
    prisma.organizationCourseShare.findMany({ where: { toOrganizationId: organizationId }, orderBy: { createdAt: "desc" }, select: { ...select, fromOrganization: { select: { name: true } } } }),
  ]);
  return { sent, received };
}

export async function revokeShare(user: SessionUser, organizationId: string, shareId: string) {
  await requireOrganizationAdmin(user, organizationId);
  const claimed = await prisma.organizationCourseShare.updateMany({ where: { id: shareId, fromOrganizationId: organizationId, status: "PENDING" }, data: { status: "REVOKED", respondedAt: new Date() } });
  if (!claimed.count) throw new NotFoundError("No pending share to revoke.");
  return { id: shareId };
}

export async function declineShare(user: SessionUser, organizationId: string, shareId: string) {
  await requireOrganizationAdmin(user, organizationId);
  const claimed = await prisma.organizationCourseShare.updateMany({ where: { id: shareId, toOrganizationId: organizationId, status: "PENDING" }, data: { status: "DECLINED", respondedAt: new Date() } });
  if (!claimed.count) throw new NotFoundError("No pending share to decline.");
  return { id: shareId };
}

const CHECKOUT_REUSE_MS = 60 * 60 * 1000;
const CHECKOUT_CLAIM_MS = 10 * 60 * 1000;

/** Free shares become seats at once; paid shares return a checkout URL and become seats when payment completes. */
export async function acceptShare(user: SessionUser, organizationId: string, shareId: string): Promise<{ url: string | null }> {
  await requireOrganizationAdmin(user, organizationId);
  // Short transaction only: claim the share/purchase. Polar calls happen after it commits,
  // so no database lock is held while waiting on an external service.
  const claim = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "OrganizationCourseShare" WHERE "id" = ${shareId} FOR UPDATE`;
    const share = await tx.organizationCourseShare.findFirst({
      where: { id: shareId, toOrganizationId: organizationId },
      include: { course: { select: { id: true, title: true, status: true } } },
    });
    if (!share || share.status === "REVOKED" || share.status === "DECLINED") throw new NotFoundError("No pending share to accept.");
    const existingPurchase = await tx.organizationCreditPurchase.findUnique({
      where: { organizationShareId: share.id },
    });
    if (share.status === "ACCEPTED") {
      // Already paid or free: nothing left to check out.
      return { kind: "done" as const, url: null, acceptedNow: false };
    }
    if (share.course.status !== "PUBLISHED") throw new UnprocessableError("This course is no longer published.");

    if (share.pricingType === "FREE" || share.priceCents <= 0) {
      const claimed = await tx.organizationCourseShare.updateMany({ where: { id: share.id, status: "PENDING" }, data: { status: "ACCEPTED", respondedAt: new Date() } });
      if (!claimed.count) throw new ConflictError("This share was already answered.");
      await tx.organizationSeatPool.upsert({
        where: { organizationId_courseId: { organizationId, courseId: share.courseId } },
        create: { organizationId, courseId: share.courseId, seats: share.seats }, update: { seats: { increment: share.seats } },
      });
      return { kind: "done" as const, url: null, acceptedNow: true };
    }

    const amountCents = share.priceCents * share.seats;
    const purchase = existingPurchase ?? await tx.organizationCreditPurchase.create({
      data: {
        organizationId,
        kind: "SEATS",
        seatCourseId: share.courseId,
        seatQuantity: share.seats,
        organizationShareId: share.id,
        amountCents,
        currency: share.currency,
      },
    });
    const checkoutAge = purchase.checkoutCreatedAt ? Date.now() - purchase.checkoutCreatedAt.getTime() : Infinity;
    if (purchase.status === "PAID") return { kind: "done" as const, url: null, acceptedNow: false };
    if (purchase.checkoutUrl && purchase.status === "PENDING" && checkoutAge < CHECKOUT_REUSE_MS) {
      return { kind: "done" as const, url: purchase.checkoutUrl, acceptedNow: false };
    }
    if (purchase.status === "CHECKOUT_CREATING" && checkoutAge < CHECKOUT_CLAIM_MS) {
      throw new ConflictError("A checkout for this share is already being prepared. Please try again in a moment.");
    }
    if (purchase.status !== "PENDING" && purchase.status !== "CHECKOUT_CREATING") {
      throw new ConflictError("This share purchase is no longer awaiting checkout.");
    }
    // Claim checkout creation so two admins cannot create two checkouts at once.
    await tx.organizationCreditPurchase.update({
      where: { id: purchase.id },
      data: { status: "CHECKOUT_CREATING", checkoutCreatedAt: new Date() },
    });
    return { kind: "checkout" as const, share, purchaseId: purchase.id, amountCents };
  });

  if (claim.kind === "done") {
    if (claim.acceptedNow) {
      const share = await prisma.organizationCourseShare.findUnique({ where: { id: shareId }, include: { course: { select: { title: true } } } });
      if (share) await recordOrganizationEvent({ organizationId, actorId: user.id, action: "share.accepted", summary: `Accepted ${share.seats} free seats in ${share.course.title}.`, metadata: { shareId } });
    }
    return { url: claim.url };
  }

  const { share } = claim;
  try {
    const product = await getPolarClient().products.create({
      name: `${share.course.title} shared seats`, description: `${share.seats} seats for ${share.course.title}`, visibility: "private", recurring_interval: null,
      prices: [{ amount_type: "fixed", price_amount: claim.amountCents, price_currency: share.currency.toLowerCase() as "usd" }],
      metadata: { organizationCreditPurchaseId: claim.purchaseId, courseId: share.courseId, seatQuantity: share.seats, organizationShareId: share.id },
    });
    const organization = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, billingEmail: true } });
    const checkout = await getPolarClient().checkouts.create({
      products: [product.id], external_customer_id: organizationId, customer_email: organization.billingEmail ?? undefined, customer_name: organization.name,
      success_url: `${env.APP_URL}/organizations/${encodeURIComponent(organizationId)}?tab=courses&share=paid`,
      return_url: `${env.APP_URL}/organizations/${encodeURIComponent(organizationId)}?tab=courses`,
      metadata: { organizationCreditPurchaseId: claim.purchaseId, organizationId, organizationShareId: share.id },
    });
    if (!checkout.url) throw new ConflictError("The card checkout did not return a URL.");
    await prisma.organizationCreditPurchase.update({
      where: { id: claim.purchaseId },
      data: { status: "PENDING", checkoutId: checkout.id, checkoutUrl: checkout.url, checkoutCreatedAt: new Date() },
    });
    return { url: checkout.url };
  } catch (error) {
    // Release the claim so the next try can create a checkout.
    await prisma.organizationCreditPurchase.updateMany({
      where: { id: claim.purchaseId, status: "CHECKOUT_CREATING" },
      data: { status: "PENDING" },
    }).catch(() => undefined);
    throw error;
  }
}
