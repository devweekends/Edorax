import { creditBalance } from "../../gamification/credits.js";
import { interviewRate, fundedAttempt } from "./funding.js";
import { env } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import type { AssignedMockInterview } from "../../../generated/prisma/index.js";
import type { InterviewAccessView } from "../../../shared/api/interviews.js";
import { ForbiddenError } from "../../../utils/errors.js";
import { startOfUtcDay } from "../chapter-qa/usage.js";
import { loadInterviewKey, testAiCredential } from "../credentials.js";
import { AiError } from "../openrouter.js";
import { releasePlatformCall, reservePlatformCall, type PlatformLimits } from "../platform-usage.js";
import { findUserGeminiVoicePurpose, loadUserGeminiVoiceKey } from "../voice/gemini-key.js";

const PLATFORM_INTERVIEW_FEATURE = "voice-live" as const;

export function interviewPlatformLimits(): PlatformLimits {
  return {
    perUserDaily: env.VOICE_LIVE_DAILY_LIMIT,
    globalDaily: env.VOICE_LIVE_GLOBAL_DAILY_LIMIT,
    perMinute: 4,
    userMessage: "You reached today's limit for interviews on Edorax's key. Try again tomorrow, or add your own Gemini key in settings.",
    globalMessage: "Edorax's interview key is busy right now. Try again shortly, or add your own Gemini key in settings.",
  };
}

export function isPathmentAssignedInterview(
  assigned: Pick<AssignedMockInterview, "organizationId" | "externalAssignmentId"> | null | undefined,
): boolean {
  return Boolean(assigned && (assigned.organizationId || assigned.externalAssignmentId));
}

export async function isPaidLearner(userId: string): Promise<boolean> {
  const paid = await prisma.payment.findFirst({
    where: {
      status: "SUCCEEDED",
      OR: [
        { amountCents: { gt: 0 } },
        { organizationContributionCents: { gt: 0 } },
        { learnerAmountCents: { gt: 0 } },
      ],
      enrollment: {
        userId,
        lifecycle: { in: ["ACTIVE", "COMPLETED"] },
      },
    },
    select: { id: true },
  });
  return Boolean(paid);
}

export async function hasActivePathmentAssignment(userId: string, email?: string | null): Promise<boolean> {
  const cleanEmail = email?.trim().toLowerCase() || null;
  const assigned = await prisma.assignedMockInterview.findFirst({
    where: {
      isActive: true,
      OR: [
        { organizationId: { not: null } },
        { externalAssignmentId: { not: null } },
      ],
      AND: [
        {
          OR: [
            { learnerId: userId },
            ...(cleanEmail ? [{ learnerEmail: cleanEmail }] : []),
          ],
        },
      ],
    },
    select: { id: true },
  });
  return Boolean(assigned);
}

/** Own Gemini key check: prefers INTERVIEW slot, falls back to GENERAL when it is a Gemini key. */
export async function findOwnInterviewGeminiPurpose(userId: string): Promise<"INTERVIEW" | "GENERAL" | null> {
  const found = await findUserGeminiVoicePurpose(userId);
  if (found === "INTERVIEW") return "INTERVIEW";
  // Prefer INTERVIEW slot if both exist
  const interviewRow = await prisma.aiCredential.findUnique({
    where: { userId_purpose: { userId, purpose: "INTERVIEW" } },
    select: { provider: true },
  });
  if (interviewRow?.provider === "GEMINI") return "INTERVIEW";
  return found;
}

export async function testOwnInterviewGeminiKey(userId: string, purpose: "INTERVIEW" | "GENERAL"): Promise<void> {
  await testAiCredential(userId, { purpose });
}

export async function getInterviewAccess(
  user: { id: string; email?: string | null },
  now = new Date(),
): Promise<InterviewAccessView> {
  const platformConfigured = Boolean(env.GEMINI_API_KEY);
  const [ownPurpose, paid, hasPathment] = await Promise.all([
    findOwnInterviewGeminiPurpose(user.id),
    isPaidLearner(user.id),
    hasActivePathmentAssignment(user.id, user.email),
  ]);
  const hasOwnKey = ownPurpose !== null;

  if (hasOwnKey) {
    return {
      canStartTracks: true,
      keySource: "byok",
      hasOwnKey: true,
      isPaidLearner: paid,
      hasPathmentAssignment: hasPathment,
      platformConfigured,
      dailyLimit: null,
      remainingToday: null,
    };
  }

  const cost = interviewRate();
  const offer = platformConfigured && !paid && cost > 0
    ? { cost, balance: await creditBalance(user.id) }
    : undefined;
  const canFund = Boolean(offer && offer.balance >= offer.cost);
  if (platformConfigured && (paid || hasPathment || canFund)) {
    const usedToday = await prisma.platformAiCall.count({
      where: { userId: user.id, feature: PLATFORM_INTERVIEW_FEATURE, createdAt: { gte: startOfUtcDay(now) } },
    });
    const dailyLimit = env.VOICE_LIVE_DAILY_LIMIT;
    const remainingToday = Math.max(0, dailyLimit - usedToday);
    return {
      ...(offer ? { creditOffer: offer } : {}),
      canStartTracks: paid || canFund,
      keySource: "platform",
      hasOwnKey: false,
      isPaidLearner: paid,
      hasPathmentAssignment: hasPathment,
      platformConfigured: true,
      dailyLimit,
      remainingToday,
    };
  }

  return {
    ...(offer ? { creditOffer: offer } : {}),
    canStartTracks: false,
    keySource: "none",
    hasOwnKey: false,
    isPaidLearner: paid,
    hasPathmentAssignment: hasPathment,
    platformConfigured,
    dailyLimit: null,
    remainingToday: null,
  };
}

/**
 * Authorize starting a new interview attempt and reserve a daily platform-key slot when needed.
 * Returns a cleanup callback to release the slot if attempt creation fails.
 */
export async function authorizeInterviewStart(
  userId: string,
  assignedInterview: Pick<AssignedMockInterview, "organizationId" | "externalAssignmentId"> | null,
  acceptedCost?: number,
): Promise<{ source: "byok" | "platform"; creditCost?: number; releaseReservation: () => Promise<void> }> {
  const ownPurpose = await findOwnInterviewGeminiPurpose(userId);
  if (ownPurpose) {
    await testOwnInterviewGeminiKey(userId, ownPurpose);
    return { source: "byok", releaseReservation: async () => undefined };
  }

  const eligibleForPlatform = isPathmentAssignedInterview(assignedInterview) || (await isPaidLearner(userId));
  const cost = interviewRate();
  const spend = !eligibleForPlatform && cost > 0 && acceptedCost === cost;
  if (!eligibleForPlatform && acceptedCost !== undefined && !spend) {
    throw new ForbiddenError("The interview price changed. Refresh and review the new rate.", "INTERVIEW_PRICE_CHANGED");
  }
  if (eligibleForPlatform || spend) {
    if (!env.GEMINI_API_KEY) {
      throw new AiError("AI_KEY_REQUIRED", "Edorax's interview key is unavailable right now. Add your own Gemini key in settings to continue.");
    }
    const callId = await reservePlatformCall({
      userId,
      feature: PLATFORM_INTERVIEW_FEATURE,
      limits: interviewPlatformLimits(),
    });
    return {
      source: "platform",
      ...(spend ? { creditCost: cost } : {}),
      releaseReservation: async () => {
        await releasePlatformCall(callId);
      },
    };
  }

  throw new ForbiddenError(
    "To start an interview, enrol in a paid course, open an interview assigned on Pathment, or add your own Gemini key in settings.",
    "INTERVIEW_ACCESS_REQUIRED",
  );
}

/**
 * Resolve the Gemini API key for live streaming or report scoring on an existing attempt.
 * Prefers the learner's own Gemini key (INTERVIEW then GENERAL); falls back to Edorax's platform key
 * when the learner is paid or the attempt is Pathment-assigned.
 */
export async function resolveInterviewGeminiKey(
  userId: string,
  assignedInterviewId?: string | null,
  sessionId?: string,
): Promise<{ apiKey: string; source: "byok" | "platform" }> {
  // Keep live reconnects and report generation on the key that funded this session.
  if (sessionId && env.GEMINI_API_KEY && await fundedAttempt(userId, sessionId)) {
    return { apiKey: env.GEMINI_API_KEY, source: "platform" };
  }
  // 1. Check learner's INTERVIEW key first (strict existing behavior)
  try {
    const apiKey = await loadInterviewKey(userId);
    return { apiKey, source: "byok" };
  } catch (error) {
    if (!(error instanceof AiError) || !["AI_KEY_REQUIRED", "AI_NOT_CONFIGURED"].includes(error.code)) {
      throw error;
    }
  }

  // 2. Check learner's GENERAL Gemini key
  const generalKey = await loadUserGeminiVoiceKey(userId);
  if (generalKey) {
    return { apiKey: generalKey.apiKey, source: "byok" };
  }

  // 3. Fall back to Edorax's platform key for paid learners or Pathment-assigned attempts
  if (env.GEMINI_API_KEY) {
    const assigned = assignedInterviewId
      ? await prisma.assignedMockInterview.findUnique({
          where: { id: assignedInterviewId },
          select: { organizationId: true, externalAssignmentId: true },
        })
      : null;
    if (isPathmentAssignedInterview(assigned) || (await isPaidLearner(userId))) {
      return { apiKey: env.GEMINI_API_KEY, source: "platform" };
    }
  }

  throw new AiError("AI_KEY_REQUIRED");
}
