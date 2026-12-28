import { env } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import { AppError, TooManyRequestsError } from "../../../utils/errors.js";
import type { QuestionDetails } from "./answer-log.js";

// Chapter question limits, counted from LearnerQuestion rows so they survive restarts
// and hold across replicas. A row is reserved before the model is called and released if
// the call fails, so a learner is not charged a question for an outage.

const MINUTE_LIMIT = 5;
/** Own-key questions have no daily limit, so this only stops a runaway page from spending the learner's credit. */
const OWN_KEY_MINUTE_LIMIT = 20;
const MINUTE_MS = 60_000;

export const QA_PAUSED_MESSAGE = "Questions are paused for today.";

export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Questions paid with the platform's own key since the start of the day. */
function platformQuestionsToday(now: Date) {
  return { ownKey: false, createdAt: { gte: startOfUtcDay(now) } };
}

/** With the learner's own key there is no daily limit, so the count never goes down. */
export async function remainingToday(
  userId: string,
  { ownKey = false, now = new Date() }: { ownKey?: boolean; now?: Date } = {}
): Promise<{ remaining: number; dailyLimit: number }> {
  const dailyLimit = env.LEARNER_QA_DAILY_LIMIT;
  if (ownKey) return { remaining: dailyLimit, dailyLimit };
  const used = await prisma.learnerQuestion.count({ where: { userId, ...platformQuestionsToday(now) } });
  return { remaining: Math.max(0, dailyLimit - used), dailyLimit };
}

/**
 * Check the limits and record the question in one step. Returns the row id. A question paid with the
 * learner's own key only has the per-minute limit. The text and labels in
 * `details` ride on the same row, so a question released after a failed call takes its text with it.
 */
export async function reserveQuestion(
  input: { userId: string; courseId: string; chapterId: string; ownKey?: boolean; details?: QuestionDetails },
  now = new Date()
): Promise<string> {
  return prisma.$transaction(async (tx) => {
    // One lock for every reservation keeps the platform-wide count exact; the work under it is three counts and an insert.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('learner-qa'))`;
    if (!input.ownKey) {
      const today = platformQuestionsToday(now);
      if ((await tx.learnerQuestion.count({ where: today })) >= env.LEARNER_QA_GLOBAL_DAILY_LIMIT) {
        throw new AppError(QA_PAUSED_MESSAGE, 503, "QA_PAUSED");
      }
      if ((await tx.learnerQuestion.count({ where: { userId: input.userId, ...today } })) >= env.LEARNER_QA_DAILY_LIMIT) {
        throw new TooManyRequestsError(`You have used your ${env.LEARNER_QA_DAILY_LIMIT} questions for today. Try again tomorrow.`);
      }
    }
    const lastMinute = await tx.learnerQuestion.count({
      where: { userId: input.userId, createdAt: { gte: new Date(now.getTime() - MINUTE_MS) } },
    });
    if (lastMinute >= (input.ownKey ? OWN_KEY_MINUTE_LIMIT : MINUTE_LIMIT)) {
      throw new TooManyRequestsError("You are asking quickly. Wait a minute and try again.");
    }
    const { details, ...usage } = input;
    const row = await tx.learnerQuestion.create({
      data: {
        ...usage,
        ...(details
          ? {
              question: details.question,
              category: details.category,
              signals: details.signals,
              questionHash: details.questionHash,
              isFollowUp: details.isFollowUp,
              followUpOfId: details.followUpOfId,
            }
          : {}),
      },
      select: { id: true },
    });
    return row.id;
  });
}

export async function recordTokens(id: string, usage: { inputTokens: number; outputTokens: number }): Promise<void> {
  await prisma.learnerQuestion.update({ where: { id }, data: usage });
}

export async function releaseQuestion(id: string): Promise<void> {
  await prisma.learnerQuestion.deleteMany({ where: { id } });
}
