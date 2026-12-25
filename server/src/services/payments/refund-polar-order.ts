import type { Prisma } from "../../generated/prisma/index.js";
import { prisma } from "../../db/prisma.js";
import { logger } from "../../utils/logger.js";
import { getRefundPolicy, refundEndsAccess } from "./refund-policy.js";

export type PolarOrderRefundedInput = {
  orderId: string;
  checkoutId: string | null;
  metadata: Record<string, unknown> | null | undefined;
  /** Polar's order status after the refund: "refunded" or "partially_refunded". */
  status: string;
  refundedAmount: number;
  totalAmount: number;
};

export type PolarRefundOutcome =
  | { revoked: true; enrollmentId: string }
  | { revoked: false; enrollmentId: string | null; reason: "no-enrollment" | "goodwill" | "already-refunded" | "not-polar" };

type RefundableEnrollment = {
  id: string;
  payment: { id: string; status: string; provider: string | null; instructorPayoutStatus: string; instructorShareCents: number; payoutWithdrawalId: string | null } | null;
};

function metadataString(metadata: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * End course access for a refunded payment: the enrollment becomes CANCELLED + DROPPED (as an
 * admin removal does, so the learner can enrol again), the payment REFUNDED, and an instructor
 * payout not yet paid is no longer owed. Guarded on the payment still being SUCCEEDED, so the admin
 * refund and Polar's webhook can both call it and only the first one changes anything.
 * Returns whether this call made the change.
 */
export async function endAccessForRefund(tx: Prisma.TransactionClient, enrollment: Pick<RefundableEnrollment, "id">): Promise<boolean> {
  await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "enrollmentId" = ${enrollment.id} FOR UPDATE`;
  const payment = await tx.payment.findUnique({
    where: { enrollmentId: enrollment.id },
    select: {
      id: true,
      status: true,
      instructorPayoutStatus: true,
      instructorShareCents: true,
      payoutWithdrawalId: true,
    },
  });
  if (!payment || payment.status !== "SUCCEEDED") return false;

  const payoutAlreadyPaid = payment.instructorPayoutStatus === "PAID";
  const payoutWithdrawalId = payment.payoutWithdrawalId;
  const refunded = await tx.payment.updateMany({
    where: { enrollmentId: enrollment.id, status: "SUCCEEDED" },
    data: {
      status: "REFUNDED",
      // A payout already paid stays recorded as paid; it needs a manual adjustment (logged below).
      ...(payoutAlreadyPaid ? {} : { instructorPayoutStatus: "NOT_DUE" as const }),
      ...(payoutWithdrawalId && !payoutAlreadyPaid ? { payoutWithdrawalId: null } : {}),
    },
  });
  if (!refunded.count) return false;
  if (payoutWithdrawalId) {
    const withdrawal = await tx.instructorWithdrawal.findUnique({ where: { id: payoutWithdrawalId } });
    if (withdrawal?.status === "REQUESTED" && withdrawal.paymentIds.includes(payment.id)) {
      const refundedPaymentIds = [...new Set([...(withdrawal.refundedPaymentIds ?? []), payment.id])];
      const amountCents = Math.max(0, withdrawal.amountCents - payment.instructorShareCents);
      await tx.instructorWithdrawal.updateMany({
        where: { id: withdrawal.id, status: "REQUESTED" },
        data: refundedPaymentIds.length < withdrawal.paymentIds.length
          ? { refundedPaymentIds, amountCents }
          : {
              refundedPaymentIds,
              amountCents: 0,
              status: "REJECTED",
              resolvedAt: new Date(),
              note: `${withdrawal.note} [No eligible earnings remain after refund reconciliation.]`.slice(0, 240),
            },
      });
    }
  }
  await tx.enrollment.update({
    where: { id: enrollment.id },
    data: { lifecycle: "CANCELLED", status: "DROPPED" },
  });
  if (payoutAlreadyPaid)
    logger.warn(
      { enrollmentId: enrollment.id, instructorShareCents: payment.instructorShareCents },
      "refund after the instructor share was paid out: needs a manual adjustment",
    );
  return true;
}

/**
 * Polar reported order.refunded. A refund at or above the Standard policy amount (paid minus fees)
 * ends access; a smaller one is goodwill and access stays. Idempotent, because Polar retries
 * webhooks and the admin refund may already have ended access.
 *
 * The access decision always uses the live saved policy so it stays consistent with admin-issued
 * refunds even if the policy has been updated since the payment was made.
 */
export async function revokePolarOrderRefund(input: PolarOrderRefundedInput): Promise<PolarRefundOutcome> {
  const enrollmentIdFromMeta = metadataString(input.metadata, "enrollmentId");
  const include = { payment: true } as const;

  const enrollment =
    (enrollmentIdFromMeta ? await prisma.enrollment.findUnique({ where: { id: enrollmentIdFromMeta }, include }) : null) ??
    // order.paid stores the order id on the payment; before that it held the checkout id.
    (await prisma.enrollment.findFirst({ where: { payment: { provider: "polar", providerRef: input.orderId } }, include })) ??
    (input.checkoutId
      ? await prisma.enrollment.findFirst({ where: { payment: { provider: "polar", providerRef: input.checkoutId } }, include })
      : null);

  if (!enrollment?.payment) {
    logger.warn({ orderId: input.orderId, checkoutId: input.checkoutId, enrollmentIdFromMeta }, "polar order.refunded with no matching enrollment");
    return { revoked: false, enrollmentId: null, reason: "no-enrollment" };
  }

  // Never touch access that was not bought through Polar, even if metadata points at it.
  if (enrollment.payment.provider !== "polar") {
    logger.warn({ orderId: input.orderId, enrollmentId: enrollment.id, provider: enrollment.payment.provider }, "polar refund for an enrollment not paid through polar");
    return { revoked: false, enrollmentId: enrollment.id, reason: "not-polar" };
  }

  if (enrollment.payment.status === "REFUNDED") {
    return { revoked: false, enrollmentId: enrollment.id, reason: "already-refunded" };
  }

  // Load the live policy to decide the Standard threshold.
  const policy = await getRefundPolicy();

  if (!refundEndsAccess({ status: input.status, refundedCents: input.refundedAmount, paidCents: enrollment.payment.amountCents, policy })) {
    logger.info(
      { orderId: input.orderId, enrollmentId: enrollment.id, refundedAmount: input.refundedAmount, paidCents: enrollment.payment.amountCents },
      "polar goodwill refund below the policy amount: course access kept",
    );
    return { revoked: false, enrollmentId: enrollment.id, reason: "goodwill" };
  }

  const changed = await prisma.$transaction((tx) => endAccessForRefund(tx, enrollment));
  if (!changed) return { revoked: false, enrollmentId: enrollment.id, reason: "already-refunded" };
  logger.info({ orderId: input.orderId, enrollmentId: enrollment.id }, "polar refund: course access removed");
  return { revoked: true, enrollmentId: enrollment.id };
}
