import type { Prisma } from "../generated/prisma/index.js";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { AppError } from "../utils/errors.js";
import { creditBalance, earnCredits, spendCredits } from "./gamification/credits.js";

type Tx = Prisma.TransactionClient;
export type Activation = {
  userId: string;
  requestId: string;
  days: number;
  grant: number;
  lessonCost: number;
  tutorCost: number;
};

export function subscriptionsEnabled() {
  return env.NODE_ENV !== "production" && env.LEARNING_SUBSCRIPTIONS_ENABLED === "true";
}

async function lockLearner(tx: Tx, userId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  if (!rows.length) throw new AppError("Learner not found.", 404, "LEARNER_NOT_FOUND");
}

export async function currentPeriod(userId: string | undefined, db: Tx = prisma, now = new Date()) {
  if (!userId || !subscriptionsEnabled()) return null;
  return db.learningPeriod.findFirst({
    where: { userId, startsAt: { lte: now }, endsAt: { gt: now } },
    orderBy: { endsAt: "desc" },
  });
}

export async function activatePeriod(input: Activation, activatedBy: string) {
  if (!subscriptionsEnabled()) throw new AppError("Subscriptions disabled.", 404, "DISABLED");
  const { userId, requestId, days, ...rates } = input;
  const duration = days * 86_400_000;
  return prisma.$transaction(async (tx) => {
    await lockLearner(tx, userId);
    const prior = await tx.learningPeriod.findUnique({ where: { userId_requestId: { userId, requestId } } });
    if (prior) {
      if (prior.grant !== rates.grant || prior.lessonCost !== rates.lessonCost || prior.tutorCost !== rates.tutorCost ||
          prior.endsAt.getTime() - prior.startsAt.getTime() !== duration) {
        throw new AppError("This request ID already has different terms.", 409, "TERMS_CHANGED");
      }
      return prior;
    }
    const learner = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, suspendedAt: true, emailVerified: true },
    });
    if (learner?.role !== "MENTEE" || learner.suspendedAt || !learner.emailVerified) {
      throw new AppError("Choose an active, verified learner.", 409, "INELIGIBLE_LEARNER");
    }
    const startsAt = new Date();
    if (await currentPeriod(userId, tx, startsAt)) {
      throw new AppError("A subscription is already active.", 409, "ALREADY_SUBSCRIBED");
    }
    const period = await tx.learningPeriod.create({
      data: { userId, requestId, activatedBy, startsAt, endsAt: new Date(startsAt.getTime() + duration), ...rates },
    });
    await earnCredits(tx, userId, "subscription:grant:" + period.id, rates.grant);
    return period;
  });
}

type Feature = "lesson" | "tutor";
const usageKey = (feature: Feature, id: string) => "subscription:" + feature + ":" + id;

async function entry(db: Tx, userId: string, sourceKey: string) {
  return db.creditEntry.findUnique({ where: { userId_sourceKey: { userId, sourceKey } }, select: { amount: true } });
}

// A tutor reconnect reuses the session ID. Check before minting, then recheck under lock
// after minting succeeds. A failed debit must never release the token to the caller.
export async function meterUsage(tx: Tx, userId: string, feature: Feature, id: string, preview = false) {
  if (!subscriptionsEnabled()) return false;
  if (!preview) await lockLearner(tx, userId);
  const period = await currentPeriod(userId, tx);
  if (!period) return false;
  const key = usageKey(feature, id);
  if (await entry(tx, userId, key)) return true;
  const cost = feature === "lesson" ? period.lessonCost : period.tutorCost;
  if ((await creditBalance(userId, tx)) < cost) {
    throw new AppError("You need " + cost + " Build Credits for this action.", 402, "INSUFFICIENT_BUILD_CREDITS");
  }
  if (!preview) await spendCredits(tx, userId, key, cost);
  return true;
}

export async function refundLesson(tx: Tx, userId: string, id: string) {
  const debit = await entry(tx, userId, usageKey("lesson", id));
  if (debit && debit.amount < 0) await earnCredits(tx, userId, "subscription:refund:" + id, -debit.amount);
}

type CourseSeat = { lifecycle: string; source: string; status: string };

export function eligibleSeat(row: CourseSeat) {
  return row.lifecycle === "PAYMENT_REQUIRED" && row.source === "SELF" && row.status !== "DROPPED";
}

export async function coveredCourse(
  enrollment: CourseSeat & { userId: string | null },
  course: { visibility: string; status: string },
  db: Tx = prisma
) {
  if (!eligibleSeat(enrollment) || course.visibility !== "PUBLIC" || course.status !== "PUBLISHED") return false;
  return Boolean(await currentPeriod(enrollment.userId ?? undefined, db));
}

export async function lessonWasMetered(userId: string, id: string) {
  return subscriptionsEnabled() && Boolean(await entry(prisma, userId, usageKey("lesson", id)));
}
