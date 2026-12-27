import type { SessionUser } from "../../types/auth.js";
import { prisma } from "../../db/prisma.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import { requireOrganizationAdmin } from "./members.js";
import { env } from "../../config/env.js";
import { getPolarClient } from "../payments/polar.js";
import { createCouponPool, listCouponPools } from "../coupons/pools.js";
import type { CreateCouponPoolInput } from "../coupons/pools.js";
import { recordOrganizationEvent } from "./audit.js";
import { logger } from "../../utils/logger.js";

const MIN_CREDITS = 5_000;
const MAX_CREDITS = 1_000_000;

export function creditPrice(credits: number) {
  const discountPercent = credits >= 500_000 ? 15 : credits >= 200_000 ? 10 : credits >= 50_000 ? 5 : 0;
  return { discountPercent, amountCents: Math.round(credits * (100 - discountPercent) / 100) };
}

export async function createOrganizationCoupon(user: SessionUser, organizationId: string, input: Omit<CreateCouponPoolInput, "organizationId">) {
  await requireOrganizationAdmin(user, organizationId);
  const pool = await createCouponPool({ ...input, organizationId });
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "coupon.created", summary: `Created coupon ${pool.label} with a $${((pool.maxSpendCents ?? 0) / 100).toFixed(2)} spend limit.`, metadata: { couponId: pool.id, maxSpendCents: pool.maxSpendCents, maxRedemptions: pool.maxRedemptions } });
  return pool;
}

export async function organizationCoupons(user: SessionUser, organizationId: string) {
  await requireOrganizationAdmin(user, organizationId);
  return listCouponPools(organizationId);
}

export async function createBillingPortalSession(user: SessionUser, organizationId: string) {
  await requireOrganizationAdmin(user, organizationId);
  const session = await getPolarClient().customerSessions.create({
    external_customer_id: organizationId,
    return_url: `${env.APP_URL}/organizations/${encodeURIComponent(organizationId)}?tab=billing`,
  });
  return { url: session.customer_portal_url };
}

export async function startCreditPurchase(user: SessionUser, organizationId: string, credits: number) {
  await requireOrganizationAdmin(user, organizationId);
  if (!Number.isInteger(credits) || credits < MIN_CREDITS || credits > MAX_CREDITS)
    throw new ConflictError(`Choose between ${MIN_CREDITS.toLocaleString()} and ${MAX_CREDITS.toLocaleString()} credits.`);

  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, name: true, billingEmail: true, purchaseOrder: true, members: { where: { userId: user.id }, select: { user: { select: { email: true, name: true } } } } },
  });
  if (!organization) throw new NotFoundError("Organization not found");
  const { amountCents } = creditPrice(credits);
  const purchase = await prisma.organizationCreditPurchase.create({ data: { organizationId, credits, amountCents } });
  const polar = getPolarClient();
  const product = await polar.products.create({
    name: `${organization.name} learning credits`,
    description: `${credits.toLocaleString()} organization learning credits`,
    visibility: "private",
    recurring_interval: null,
    prices: [{ amount_type: "fixed", price_amount: amountCents, price_currency: "usd" }],
    metadata: { organizationCreditPurchaseId: purchase.id },
  });
  const email = organization.billingEmail ?? organization.members[0]?.user.email ?? undefined;
  const checkout = await polar.checkouts.create({
    products: [product.id],
    external_customer_id: organizationId,
    customer_email: email,
    customer_name: organization.members[0]?.user.name ?? organization.name,
    success_url: `${env.APP_URL}/organizations/${encodeURIComponent(organizationId)}?tab=billing&billing=paid`,
    return_url: `${env.APP_URL}/organizations/${encodeURIComponent(organizationId)}?tab=billing`,
    metadata: { organizationCreditPurchaseId: purchase.id, organizationId },
  });
  if (!checkout.url) throw new ConflictError("The card checkout did not return a URL.");
  await prisma.organizationCreditPurchase.update({ where: { id: purchase.id }, data: { checkoutId: checkout.id } });
  return { url: checkout.url };
}

export async function startSeatPurchase(user: SessionUser, organizationId: string, courseId: string, seats: number) {
  await requireOrganizationAdmin(user, organizationId);
  const course = await prisma.course.findFirst({ where: { id: courseId, organizationId: null, orgAssignable: true, status: "PUBLISHED", pricingType: "PAID" }, select: { id: true, title: true, priceCents: true, currency: true } });
  if (!course) throw new NotFoundError("Published paid course not found, or it is not available to organizations");
  const quantityDiscount = seats >= 500 ? 15 : seats >= 200 ? 10 : seats >= 50 ? 5 : 0;
  const amountCents = Math.round(course.priceCents * seats * (100 - quantityDiscount) / 100);
  const purchase = await prisma.organizationCreditPurchase.create({ data: { organizationId, kind: "SEATS", seatCourseId: course.id, seatQuantity: seats, amountCents, currency: course.currency } });
  const product = await getPolarClient().products.create({
    name: `${course.title} organization seats`, description: `${seats} seats for ${course.title}`,
    visibility: "private", recurring_interval: null,
    prices: [{ amount_type: "fixed", price_amount: amountCents, price_currency: course.currency.toLowerCase() as "usd" }],
    metadata: { organizationCreditPurchaseId: purchase.id, courseId: course.id, seatQuantity: seats },
  });
  const organization = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, billingEmail: true } });
  const checkout = await getPolarClient().checkouts.create({
    products: [product.id], external_customer_id: organizationId,
    customer_email: organization.billingEmail ?? undefined, customer_name: organization.name,
    success_url: `${env.APP_URL}/organizations/${encodeURIComponent(organizationId)}?tab=billing&billing=paid`,
    return_url: `${env.APP_URL}/organizations/${encodeURIComponent(organizationId)}?tab=billing`,
    metadata: { organizationCreditPurchaseId: purchase.id, organizationId },
  });
  if (!checkout.url) throw new ConflictError("The card checkout did not return a URL.");
  await prisma.organizationCreditPurchase.update({ where: { id: purchase.id }, data: { checkoutId: checkout.id } });
  return { url: checkout.url, discountPercent: quantityDiscount };
}

export async function fulfillCreditPurchase(input: { orderId: string; checkoutId: string | null; metadata: Record<string, unknown> | null }) {
  const purchaseId = typeof input.metadata?.organizationCreditPurchaseId === "string" ? input.metadata.organizationCreditPurchaseId : null;
  if (!purchaseId) return false;
  const result = await prisma.$transaction(async (tx) => {
    const purchase = await tx.organizationCreditPurchase.findUnique({ where: { id: purchaseId } });
    if (!purchase || purchase.status !== "PENDING") return { fulfilled: false, revokedShare: false };
    // A share checkout can be replaced when the old link expires; the purchase id in the
    // paid order metadata is what ties payment to this purchase.
    if (!purchase.organizationShareId && purchase.checkoutId && input.checkoutId !== purchase.checkoutId) return { fulfilled: false, revokedShare: false };
    if (purchase.organizationShareId) {
      await tx.$queryRaw`SELECT "id" FROM "OrganizationCourseShare" WHERE "id" = ${purchase.organizationShareId} FOR UPDATE`;
      const share = await tx.organizationCourseShare.findUnique({ where: { id: purchase.organizationShareId }, select: { status: true } });
      if (!share || share.status !== "PENDING") {
        const flagged = await tx.organizationCreditPurchase.updateMany({
          where: { id: purchase.id, status: "PENDING" },
          data: { status: "REFUND_REQUIRED", orderId: input.orderId, paidAt: new Date() },
        });
        return { fulfilled: false, revokedShare: Boolean(flagged.count) };
      }
    }
    const claimed = await tx.organizationCreditPurchase.updateMany({
      where: { id: purchase.id, status: "PENDING" },
      data: { status: "PAID", orderId: input.orderId, paidAt: new Date() },
    });
    if (!claimed.count) return { fulfilled: false, revokedShare: false };
    if (purchase.organizationShareId) {
      const accepted = await tx.organizationCourseShare.updateMany({
        where: { id: purchase.organizationShareId, status: "PENDING" },
        data: { status: "ACCEPTED", respondedAt: new Date() },
      });
      if (!accepted.count) throw new Error("The shared course offer changed while the checkout was completing.");
    }
    if (purchase.kind === "SEATS" && purchase.seatCourseId && purchase.seatQuantity) {
      await tx.organizationSeatPool.upsert({
        where: { organizationId_courseId: { organizationId: purchase.organizationId, courseId: purchase.seatCourseId } },
        create: { organizationId: purchase.organizationId, courseId: purchase.seatCourseId, seats: purchase.seatQuantity },
        update: { seats: { increment: purchase.seatQuantity } },
      });
    } else {
      await tx.organization.update({ where: { id: purchase.organizationId }, data: { creditBalance: { increment: purchase.credits } } });
    }
    return { fulfilled: true, revokedShare: false };
  });
  if (!result.fulfilled && result.revokedShare) {
    logger.warn({ purchaseId, orderId: input.orderId }, "paid organization share checkout was revoked before fulfillment; manual refund reconciliation required");
    return false;
  }
  const fulfilled = result.fulfilled;
  if (fulfilled) {
    const purchase = await prisma.organizationCreditPurchase.findUnique({ where: { id: purchaseId }, select: { organizationId: true, credits: true, amountCents: true, kind: true, seatQuantity: true } });
    if (purchase) await recordOrganizationEvent({ organizationId: purchase.organizationId, action: "spend.completed", summary: `Paid $${(purchase.amountCents / 100).toFixed(2)} for ${purchase.kind === "SEATS" ? `${purchase.seatQuantity ?? 0} course seats` : `${purchase.credits.toLocaleString()} credits`}.`, metadata: { purchaseId, orderId: input.orderId, amountCents: purchase.amountCents, kind: purchase.kind, credits: purchase.credits, seats: purchase.seatQuantity } });
  }
  return fulfilled;
}
