import { prisma } from "../../db/prisma.js";
import { AppError, TooManyRequestsError } from "../../utils/errors.js";
import { startOfUtcDay } from "./chapter-qa/usage.js";

// Daily caps for model calls paid with the platform's own key. A row is reserved under a
// lock before the model is called, so parallel requests cannot all pass the check at once,
// and the caps hold across restarts and replicas. A row is released only when the provider
// refused the call before doing any work; a call that got an answer (even one we could not
// use) stays counted, so nobody can get free calls by making the answer fail.

export type PlatformFeature = "short-answer" | "help-reply" | "voice-ai" | "voice-tts" | "voice-stt" | "voice-live" | "qa-eval";

export type PlatformLimits = {
  perUserDaily: number;
  globalDaily: number;
  /** Calls one user may start in any 60 seconds. */
  perMinute?: number;
  /** What the user sees at their own daily cap. */
  userMessage: string;
  /** What the user sees when the platform-wide cap is reached. */
  globalMessage: string;
};

const MINUTE_MS = 60_000;

export async function reservePlatformCall(
  input: { userId: string; feature: PlatformFeature; limits: PlatformLimits },
  now = new Date()
): Promise<string> {
  const { userId, feature, limits } = input;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`platform-ai:${feature}`}))`;
    const dayStart = startOfUtcDay(now);
    const today = await tx.platformAiCall.count({ where: { feature, createdAt: { gte: dayStart } } });
    if (today >= limits.globalDaily) throw new AppError(limits.globalMessage, 503, "AI_DAILY_CAP");
    const perUser = await tx.platformAiCall.count({ where: { userId, feature, createdAt: { gte: dayStart } } });
    // Its own code, so clients can tell "done for today" from "slow down for a minute".
    if (perUser >= limits.perUserDaily) throw new TooManyRequestsError(limits.userMessage, "AI_USER_DAILY_CAP");
    if (limits.perMinute) {
      const lastMinute = await tx.platformAiCall.count({
        where: { userId, feature, createdAt: { gte: new Date(now.getTime() - MINUTE_MS) } },
      });
      if (lastMinute >= limits.perMinute) throw new TooManyRequestsError("You are going quickly. Wait a minute and try again.");
    }
    const row = await tx.platformAiCall.create({ data: { userId, feature }, select: { id: true } });
    return row.id;
  });
}

export async function recordPlatformTokens(id: string, usage: { inputTokens: number; outputTokens: number }): Promise<void> {
  await prisma.platformAiCall.update({ where: { id }, data: usage }).catch(() => undefined);
}

/** Give the call back. Use only when the provider did not bill it (see providerDidNotBill). */
export async function releasePlatformCall(id: string): Promise<void> {
  await prisma.platformAiCall.deleteMany({ where: { id } });
}

/** Codes where the provider rejected the request before generating anything. */
const NOT_BILLED = new Set(["AI_NOT_CONFIGURED", "AI_KEY_INVALID", "AI_OUT_OF_CREDIT", "AI_RATE_LIMITED", "AI_MODEL_UNAVAILABLE"]);

export function providerDidNotBill(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && NOT_BILLED.has(code);
}
