import { env } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import type { Prisma } from "../../../generated/prisma/index.js";
import { AppError } from "../../../utils/errors.js";
import { earnCredits, spendCredits } from "../../gamification/credits.js";
import { subscriptionsEnabled } from "../../learning-subscription.js";

export function interviewRate() {
  return subscriptionsEnabled() ? env.INTERVIEW_BUILD_CREDITS : 0;
}

const debit = (sessionId: string) => "subscription:interview:" + sessionId;
const refund = (sessionId: string) => "subscription:interview-refund:" + sessionId;

function entry(tx: Prisma.TransactionClient, userId: string, sourceKey: string) {
  return tx.creditEntry.findUnique({
    where: { userId_sourceKey: { userId, sourceKey } },
    select: { amount: true },
  });
}

// Called inside the attempt transaction under its existing learner lock.
// spendCredits returns a balance even on insufficient funds. Require an actual debit.
export async function chargeInterview(tx: Prisma.TransactionClient, userId: string, sessionId: string, cost: number) {
  if (cost <= 0 || cost !== interviewRate()) {
    throw new AppError("Review the current interview price.", 409, "INTERVIEW_PRICE_CHANGED");
  }
  const key = debit(sessionId);
  await spendCredits(tx, userId, key, cost);
  if ((await entry(tx, userId, key))?.amount !== -cost) {
    throw new AppError("You need " + cost + " Build Credits for this interview.", 402, "INSUFFICIENT_BUILD_CREDITS");
  }
}

export async function fundedAttempt(userId: string, sessionId: string) {
  if (!subscriptionsEnabled()) return false;
  const paid = await entry(prisma, userId, debit(sessionId));
  return Boolean(paid && paid.amount < 0 && !(await entry(prisma, userId, refund(sessionId))));
}

export async function refundUnusedInterview(tx: Prisma.TransactionClient, userId: string, sessionId: string) {
  if (!subscriptionsEnabled()) return;
  const paid = await entry(tx, userId, debit(sessionId));
  if (!paid || paid.amount >= 0) return;
  // Relay objects predate the last transcript write. Check the terminal row under the closing transaction.
  const abandoned = await tx.aiInterviewSession.findFirst({
    where: { id: sessionId, userId, status: "ABANDONED", turnCount: 0 },
    select: { id: true },
  });
  if (abandoned) await earnCredits(tx, userId, refund(sessionId), -paid.amount);
}
