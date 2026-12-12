import { env, voiceAiPlatformAvailable } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import type { Prisma, VoiceSession } from "../../../generated/prisma/index.js";
import type { VoiceSessionView, VoiceStatusResponse, VoiceStreamEvent } from "../../../shared/voice/api.js";
import { VOICE_MODE_META, voiceModeFromPrisma, voiceModeToPrisma, type VoiceMode } from "../../../shared/voice/modes.js";
import {
  VoiceBoardSchema,
  VoiceSessionSummarySchema,
  VoiceTranscriptSchema,
  type StartVoiceSessionInput,
  type VoiceBoard,
  type VoiceSessionSummary,
  type VoiceTurn,
  type VoiceTurnInput,
} from "../../../shared/voice/schema.js";
import type { SessionUser } from "../../../types/auth.js";
import { AppError, BadRequestError, ConflictError, NotFoundError, TooManyRequestsError } from "../../../utils/errors.js";
import { loadBlockForSubmission } from "../../blocks/access.js";
import { loadAskableChapter } from "../chapter-qa/service.js";
import { loadTutorPersonalizationForPrompt } from "../../learner/tutor-personalization.js";
import { teachingText } from "../chapter-qa/teaching-text.js";
import { startOfUtcDay } from "../chapter-qa/usage.js";
import { parseEncryptionKey } from "../credential-crypto.js";
import { loadAiKeyForUse } from "../credentials.js";
import {
  AiError,
  createChatCompletion,
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_INTERVIEW_MODEL,
  type AiProviderName,
} from "../openrouter.js";
import {
  providerDidNotBill,
  recordPlatformTokens,
  releasePlatformCall,
  reservePlatformCall,
  type PlatformLimits,
} from "../platform-usage.js";
import {
  buildVoiceSummaryMessages,
  buildVoiceSystemPrompt,
  buildVoiceTurnMessages,
  checkSafeVoiceReply,
  defaultOpeningForSession,
  parseVoiceReply,
  parseVoiceSummary,
  splitSpokenSentences,
  type VoicePromptContext,
} from "./prompts.js";
import { isVoiceSttAvailable } from "./stt.js";
import { isVoiceTtsAvailable } from "./tts.js";

export type VoiceServiceDeps = {
  fetchImpl?: typeof fetch;
  encryptionKey?: Buffer | null;
  now?: () => Date;
  completeChat?: typeof createChatCompletion;
};

const TURN_MAX_TOKENS = 240;
const SUMMARY_MAX_TOKENS = 900;
const TURN_TIMEOUT_MS = 35_000;
const SUMMARY_TIMEOUT_MS = 45_000;

function voicePlatformLimits(): PlatformLimits {
  return {
    perUserDaily: env.VOICE_AI_DAILY_TURNS_LIMIT,
    globalDaily: env.VOICE_AI_GLOBAL_DAILY_LIMIT,
    perMinute: 12,
    userMessage: "You reached your daily voice AI limit. Add your own AI key in settings or try again tomorrow.",
    globalMessage: "Voice AI is busy right now. Add your own AI key in settings or try again later.",
  };
}

function resolvePlatformKey(): { provider: AiProviderName; apiKey: string; model: string } | null {
  if (!voiceAiPlatformAvailable) return null;
  if (env.ANTHROPIC_API_KEY) {
    return { provider: "ANTHROPIC", apiKey: env.ANTHROPIC_API_KEY, model: DEFAULT_ANTHROPIC_MODEL };
  }
  if (env.OPENROUTER_API_KEY) {
    return {
      provider: "OPENROUTER",
      apiKey: env.OPENROUTER_API_KEY,
      model: env.LEARNER_QA_OPENROUTER_MODEL ?? env.OPENROUTER_REVIEW_MODEL ?? DEFAULT_INTERVIEW_MODEL,
    };
  }
  if (env.GEMINI_API_KEY) {
    return {
      provider: "GEMINI",
      apiKey: env.GEMINI_API_KEY,
      model: env.LEARNER_QA_GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
    };
  }
  return null;
}

function byokEncryptionAvailable(deps: VoiceServiceDeps): boolean {
  const key = deps.encryptionKey !== undefined ? deps.encryptionKey : parseEncryptionKey(env.AI_KEY_ENCRYPTION_KEY);
  return key !== null;
}

type ResolvedVoiceCredential = {
  source: "byok" | "platform";
  provider: AiProviderName;
  apiKey: string;
  model: string;
  reservationId?: string;
};

async function resolveVoiceCredential(userId: string, deps: VoiceServiceDeps, now: Date): Promise<ResolvedVoiceCredential> {
  if (!env.VOICE_AI_ENABLED) {
    throw new AppError("Voice AI is turned off on this server.", 503, "VOICE_DISABLED");
  }

  if (byokEncryptionAvailable(deps)) {
    const hasRow = await prisma.aiCredential.findUnique({ where: { userId }, select: { id: true } });
    if (hasRow) {
      const loaded = await loadAiKeyForUse(userId, { encryptionKey: deps.encryptionKey });
      return { source: "byok", ...loaded };
    }
  }

  const platform = resolvePlatformKey();
  if (!platform) {
    throw new AiError("AI_KEY_REQUIRED", "Add your AI provider key in settings to start a voice session.");
  }

  const reservationId = await reservePlatformCall(
    { userId, feature: "voice-ai", limits: voicePlatformLimits() },
    now
  );
  return { source: "platform", ...platform, reservationId };
}

// ---- Views ---------------------------------------------------------------------

function readTranscript(value: unknown): VoiceTurn[] {
  const parsed = VoiceTranscriptSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

function readBoard(value: unknown): VoiceBoard | null {
  if (!value) return null;
  const parsed = VoiceBoardSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function readSummary(value: unknown): VoiceSessionSummary | null {
  if (!value) return null;
  const parsed = VoiceSessionSummarySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function toVoiceSessionView(row: VoiceSession, now = new Date()): VoiceSessionView {
  const endTime = row.finishedAt ?? now;
  const elapsedSeconds = Math.max(0, Math.floor((endTime.getTime() - row.createdAt.getTime()) / 1000));
  const limitReached = row.turnCount >= row.maxTurns || elapsedSeconds >= row.maxDurationSeconds;
  return {
    id: row.id,
    mode: voiceModeFromPrisma(row.mode),
    status: row.status,
    title: row.title,
    topic: row.topic,
    courseId: row.courseId,
    chapterId: row.chapterId,
    blockId: row.blockId,
    transcript: readTranscript(row.transcript),
    board: readBoard(row.board),
    turnCount: row.turnCount,
    maxTurns: row.maxTurns,
    maxDurationSeconds: row.maxDurationSeconds,
    elapsedSeconds,
    limitReached,
    canFinish: row.status === "ACTIVE" && row.turnCount >= 1,
    summary: readSummary(row.summary),
    startedAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

// ---- Server-only context loader ------------------------------------------------

type LoadedServerContext = {
  chapterText: string | null;
  privateRubric: string | null;
  blockPromptContext: string | null;
  courseId: string | null;
  chapterId: string | null;
  blockId: string | null;
};

function extractPrivateRubric(config: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (typeof config.rubric === "string" && config.rubric.trim()) parts.push(config.rubric.trim());
  if (typeof config.sampleAnswer === "string" && config.sampleAnswer.trim()) {
    parts.push(`Reference answer: ${config.sampleAnswer.trim()}`);
  }
  if (typeof config.solution === "string" && config.solution.trim()) {
    parts.push(`Reference solution: ${config.solution.trim()}`);
  }
  return parts.length > 0 ? parts.join("\n\n") : null;
}

function extractSafeBlockPrompt(config: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (typeof config.title === "string" && config.title.trim()) parts.push(`Title: ${config.title.trim()}`);
  if (typeof config.prompt === "string" && config.prompt.trim()) parts.push(`Prompt: ${config.prompt.trim()}`);
  if (typeof config.question === "string" && config.question.trim()) parts.push(`Question: ${config.question.trim()}`);
  if (typeof config.starterCode === "string" && config.starterCode.trim()) {
    parts.push(`Starter code:\n${config.starterCode.trim().slice(0, 1200)}`);
  }
  return parts.length > 0 ? parts.join("\n") : null;
}

export async function loadTrustedVoiceContext(
  user: SessionUser,
  refs: { courseId?: string | null; chapterId?: string | null; blockId?: string | null }
): Promise<LoadedServerContext> {
  let chapterText: string | null = null;
  let privateRubric: string | null = null;
  let blockPromptContext: string | null = null;
  let courseId = refs.courseId ?? null;
  let chapterId = refs.chapterId ?? null;
  const blockId = refs.blockId ?? null;

  if (blockId) {
    const loaded = await loadBlockForSubmission(blockId, user);
    courseId = loaded.block.chapter.courseId;
    chapterId = loaded.block.chapter.id;
    const config = (loaded.block.config ?? {}) as Record<string, unknown>;
    privateRubric = extractPrivateRubric(config);
    blockPromptContext = extractSafeBlockPrompt(config);
  }

  if (chapterId) {
    const loaded = await loadAskableChapter(chapterId, user);
    courseId = loaded.chapter.courseId;
    const rawText = teachingText(loaded.chapter.source);
    chapterText = rawText ? `${loaded.chapter.course.title} - ${loaded.chapter.title}\n\n${rawText}` : null;
  }

  return { chapterText, privateRubric, blockPromptContext, courseId, chapterId, blockId };
}

// ---- Public Service Functions --------------------------------------------------

export async function getVoiceStatus(userId: string, deps: VoiceServiceDeps = {}): Promise<VoiceStatusResponse> {
  const now = deps.now ? deps.now() : new Date();
  if (!env.VOICE_AI_ENABLED) {
    return {
      available: false,
      source: "none",
      ttsAvailable: false,
      sttAvailable: false,
      liveAvailable: false,
      remainingTurns: 0,
      dailyLimit: env.VOICE_AI_DAILY_TURNS_LIMIT,
      maxMinutes: env.VOICE_AI_MAX_MINUTES,
    };
  }

  const sttAvailable = await isVoiceSttAvailable(userId, deps.encryptionKey);
  const ttsAvailable = await isVoiceTtsAvailable(userId, deps.encryptionKey);

  if (byokEncryptionAvailable(deps)) {
    const cred = await prisma.aiCredential.findUnique({ where: { userId }, select: { id: true, provider: true } });
    if (cred) {
      const liveAvailable = env.VOICE_LIVE_ENABLED && (cred.provider === "GEMINI" || Boolean(env.GEMINI_API_KEY));
      return {
        available: true,
        source: "byok",
        ttsAvailable,
        sttAvailable,
        liveAvailable,
        remainingTurns: null,
        dailyLimit: null,
        maxMinutes: env.VOICE_AI_MAX_MINUTES,
      };
    }
  }

  if (resolvePlatformKey()) {
    const usedToday = await prisma.platformAiCall.count({
      where: { userId, feature: "voice-ai", createdAt: { gte: startOfUtcDay(now) } },
    });
    const remainingTurns = Math.max(0, env.VOICE_AI_DAILY_TURNS_LIMIT - usedToday);
    const liveAvailable = env.VOICE_LIVE_ENABLED && Boolean(env.GEMINI_API_KEY);
    return {
      available: true,
      source: "platform",
      ttsAvailable,
      sttAvailable,
      liveAvailable,
      remainingTurns,
      dailyLimit: env.VOICE_AI_DAILY_TURNS_LIMIT,
      maxMinutes: env.VOICE_AI_MAX_MINUTES,
    };
  }

  return {
    available: false,
    source: "none",
    ttsAvailable,
    sttAvailable,
    liveAvailable: false,
    remainingTurns: 0,
    dailyLimit: null,
    maxMinutes: env.VOICE_AI_MAX_MINUTES,
  };
}

export async function startVoiceSession(
  user: SessionUser,
  input: StartVoiceSessionInput,
  deps: VoiceServiceDeps = {}
): Promise<VoiceSessionView> {
  if (!env.VOICE_AI_ENABLED) {
    throw new AppError("Voice AI is turned off on this server.", 503, "VOICE_DISABLED");
  }

  const now = deps.now ? deps.now() : new Date();
  const status = await getVoiceStatus(user.id, deps);
  if (!status.available) {
    throw new AiError("AI_KEY_REQUIRED", "Add your AI provider key in settings to start a voice session.");
  }

  const trusted = await loadTrustedVoiceContext(user, {
    courseId: input.courseId,
    chapterId: input.chapterId,
    blockId: input.blockId,
  });

  const prismaMode = voiceModeToPrisma(input.mode);

  if (input.resume !== false && (trusted.blockId || trusted.chapterId)) {
    const existing = await prisma.voiceSession.findFirst({
      where: {
        userId: user.id,
        mode: prismaMode,
        status: "ACTIVE",
        ...(trusted.blockId ? { blockId: trusted.blockId } : { chapterId: trusted.chapterId }),
      },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      const view = toVoiceSessionView(existing, now);
      if (!view.limitReached) return view;
    }
  }

  // Bound how many sessions one learner can open in a day. Not a lock: a burst can pass by a few,
  // which is fine for a guard on table size. Cost is capped separately where the model is called.
  const startedToday = await prisma.voiceSession.count({ where: { userId: user.id, createdAt: { gte: startOfUtcDay(now) } } });
  if (startedToday >= env.VOICE_AI_DAILY_SESSIONS_LIMIT) {
    throw new TooManyRequestsError("You started a lot of voice sessions today. Try again tomorrow.");
  }

  const meta = VOICE_MODE_META[input.mode];
  const maxTurns = input.maxTurns ?? meta.defaultMaxTurns;
  const maxMinutes = Math.min(input.maxMinutes ?? meta.defaultMaxMinutes, env.VOICE_AI_MAX_MINUTES);
  const opening = defaultOpeningForSession({
    mode: input.mode,
    title: input.title,
    topic: input.topic,
    opening: input.opening,
  });

  const initialTurn: VoiceTurn = {
    role: "assistant",
    content: opening,
    at: now.toISOString(),
    inputKind: "voice",
  };

  const storedContext = [input.promptContext?.trim(), input.focus?.length ? `Focus: ${input.focus.join(", ")}` : null]
    .filter(Boolean)
    .join("\n\n");

  const row = await prisma.voiceSession.create({
    data: {
      userId: user.id,
      mode: prismaMode,
      status: "ACTIVE",
      title: input.title,
      topic: input.topic ?? null,
      courseId: trusted.courseId,
      chapterId: trusted.chapterId,
      blockId: trusted.blockId,
      promptContext: storedContext || null,
      transcript: [initialTurn] as unknown as Prisma.InputJsonValue,
      turnCount: 0,
      maxTurns,
      maxDurationSeconds: maxMinutes * 60,
    },
  });

  return toVoiceSessionView(row, now);
}

export async function loadOwnedVoiceSession(sessionId: string, userId: string): Promise<VoiceSession> {
  const row = await prisma.voiceSession.findFirst({ where: { id: sessionId, userId } });
  if (!row) throw new NotFoundError("Voice session not found", "VOICE_SESSION_NOT_FOUND");
  return row;
}

export async function getVoiceSession(
  user: SessionUser,
  sessionId: string,
  deps: VoiceServiceDeps = {}
): Promise<VoiceSessionView> {
  const row = await loadOwnedVoiceSession(sessionId, user.id);
  return toVoiceSessionView(row, deps.now ? deps.now() : new Date());
}

export async function listRecentVoiceSessions(
  user: SessionUser,
  filter: { mode?: VoiceMode; chapterId?: string; blockId?: string; limit?: number } = {},
  deps: VoiceServiceDeps = {}
): Promise<VoiceSessionView[]> {
  const now = deps.now ? deps.now() : new Date();
  const rows = await prisma.voiceSession.findMany({
    where: {
      userId: user.id,
      ...(filter.mode ? { mode: voiceModeToPrisma(filter.mode) } : {}),
      ...(filter.chapterId ? { chapterId: filter.chapterId } : {}),
      ...(filter.blockId ? { blockId: filter.blockId } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: Math.min(filter.limit ?? 10, 20),
  });
  return rows.map((row) => toVoiceSessionView(row, now));
}

export async function submitVoiceTurn(
  user: SessionUser,
  sessionId: string,
  input: VoiceTurnInput,
  onEvent?: (event: VoiceStreamEvent) => void,
  deps: VoiceServiceDeps = {}
): Promise<VoiceSessionView> {
  const now = deps.now ? deps.now() : new Date();
  const row = await loadOwnedVoiceSession(sessionId, user.id);
  if (row.status !== "ACTIVE") {
    throw new BadRequestError("This voice session is already finished.", "VOICE_SESSION_CLOSED");
  }

  const currentView = toVoiceSessionView(row, now);
  if (currentView.limitReached) {
    throw new BadRequestError(
      "This voice session reached its turn or time limit. Finish it to see your summary.",
      "VOICE_LIMIT_REACHED"
    );
  }

  const mode = voiceModeFromPrisma(row.mode);
  const transcript = readTranscript(row.transcript);
  const trusted = await loadTrustedVoiceContext(user, {
    courseId: row.courseId,
    chapterId: row.chapterId,
    blockId: row.blockId,
  });

  const combinedContext = [row.promptContext, trusted.blockPromptContext].filter(Boolean).join("\n\n") || null;
  const { promptBlock } = await loadTutorPersonalizationForPrompt(
    user.id,
    row.chapterId ? { chapterId: row.chapterId } : undefined
  );
  const promptCtx: VoicePromptContext = {
    mode,
    title: row.title,
    topic: row.topic,
    promptContext: combinedContext,
    chapterText: trusted.chapterText,
    privateRubric: trusted.privateRubric,
    focus: [],
    turnCount: row.turnCount,
    maxTurns: row.maxTurns,
    personalization: promptBlock || undefined,
  };

  const userTurn: VoiceTurn = {
    role: "user",
    content: input.text,
    at: now.toISOString(),
    inputKind: input.inputKind,
  };

  const nextTurnCount = row.turnCount + 1;
  const isFinalAllowedTurn = nextTurnCount >= row.maxTurns;

  let assistantTurn: VoiceTurn | null = null;
  let nextBoard: VoiceBoard | null = readBoard(row.board);
  let usedModel = row.model;

  if (!isFinalAllowedTurn) {
    const cred = await resolveVoiceCredential(user.id, deps, now);
    usedModel = cred.model;
    const systemPrompt = buildVoiceSystemPrompt(promptCtx);
    const messages = buildVoiceTurnMessages(promptCtx, transcript, input.text);
    const completeChat = deps.completeChat ?? createChatCompletion;

    let rawReply: string;
    try {
      rawReply = await completeChat({
        provider: cred.provider,
        apiKey: cred.apiKey,
        model: cred.model,
        messages,
        maxTokens: TURN_MAX_TOKENS,
        temperature: 0.45,
        timeoutMs: TURN_TIMEOUT_MS,
        fetchImpl: deps.fetchImpl,
        onUsage: cred.reservationId ? (usage) => void recordPlatformTokens(cred.reservationId!, usage) : undefined,
      });
    } catch (error) {
      if (cred.reservationId && providerDidNotBill(error)) {
        await releasePlatformCall(cred.reservationId);
      }
      throw error;
    }

    const parsed = parseVoiceReply(rawReply);
    const safeSpoken = checkSafeVoiceReply(parsed.spoken, promptCtx, systemPrompt);
    if (parsed.board && VOICE_MODE_META[mode].supportsBoard) {
      nextBoard = parsed.board;
      onEvent?.({ type: "board", board: parsed.board });
    }

    for (const sentence of splitSpokenSentences(safeSpoken)) {
      onEvent?.({ type: "delta", text: `${sentence} ` });
      onEvent?.({ type: "sentence", text: sentence });
    }

    assistantTurn = {
      role: "assistant",
      content: safeSpoken,
      at: new Date().toISOString(),
      inputKind: "voice",
      ...(parsed.board ? { board: parsed.board } : {}),
    };
  }

  const nextTranscript = assistantTurn ? [...transcript, userTurn, assistantTurn] : [...transcript, userTurn];

  // Compare-and-set on turnCount stops two tabs from appending duplicate turns concurrently.
  const updated = await prisma.voiceSession.updateMany({
    where: { id: row.id, userId: user.id, status: "ACTIVE", turnCount: row.turnCount },
    data: {
      transcript: nextTranscript as unknown as Prisma.InputJsonValue,
      board: (nextBoard ?? undefined) as Prisma.InputJsonValue | undefined,
      turnCount: nextTurnCount,
      model: usedModel,
    },
  });
  if (updated.count === 0) {
    throw new ConflictError("Another reply was just saved for this voice session. Refresh and try again.", "VOICE_CONFLICT");
  }

  const fresh = await loadOwnedVoiceSession(row.id, user.id);
  const view = toVoiceSessionView(fresh, deps.now ? deps.now() : new Date());
  onEvent?.({ type: "done", session: view });
  return view;
}

export async function finishVoiceSession(
  user: SessionUser,
  sessionId: string,
  deps: VoiceServiceDeps = {}
): Promise<VoiceSessionView> {
  const now = deps.now ? deps.now() : new Date();
  const row = await loadOwnedVoiceSession(sessionId, user.id);
  if (row.status === "FINISHED") {
    return toVoiceSessionView(row, now);
  }
  if (row.status === "ABANDONED") {
    throw new BadRequestError("This voice session was already cancelled.", "VOICE_SESSION_CLOSED");
  }
  if (row.turnCount < 1) {
    throw new BadRequestError("Give at least one spoken or typed answer before finishing.", "VOICE_NEEDS_TURN");
  }

  const mode = voiceModeFromPrisma(row.mode);
  const transcript = readTranscript(row.transcript);
  const trusted = await loadTrustedVoiceContext(user, {
    courseId: row.courseId,
    chapterId: row.chapterId,
    blockId: row.blockId,
  });

  const combinedContext = [row.promptContext, trusted.blockPromptContext].filter(Boolean).join("\n\n") || null;
  const { promptBlock } = await loadTutorPersonalizationForPrompt(
    user.id,
    row.chapterId ? { chapterId: row.chapterId } : undefined
  );
  const promptCtx: VoicePromptContext = {
    mode,
    title: row.title,
    topic: row.topic,
    promptContext: combinedContext,
    chapterText: trusted.chapterText,
    privateRubric: trusted.privateRubric,
    focus: [],
    turnCount: row.turnCount,
    maxTurns: row.maxTurns,
    personalization: promptBlock || undefined,
  };

  const cred = await resolveVoiceCredential(user.id, deps, now);
  const messages = buildVoiceSummaryMessages(promptCtx, transcript);
  const completeChat = deps.completeChat ?? createChatCompletion;

  let rawSummary: string;
  try {
    rawSummary = await completeChat({
      provider: cred.provider,
      apiKey: cred.apiKey,
      model: cred.model,
      messages,
      maxTokens: SUMMARY_MAX_TOKENS,
      temperature: 0.3,
      timeoutMs: SUMMARY_TIMEOUT_MS,
      fetchImpl: deps.fetchImpl,
      onUsage: cred.reservationId ? (usage) => void recordPlatformTokens(cred.reservationId!, usage) : undefined,
    });
  } catch (error) {
    if (cred.reservationId && providerDidNotBill(error)) {
      await releasePlatformCall(cred.reservationId);
    }
    throw error;
  }

  const summary = parseVoiceSummary(rawSummary, transcript, mode);
  const saved = await prisma.voiceSession.update({
    where: { id: row.id },
    data: {
      status: "FINISHED",
      summary: summary as unknown as Prisma.InputJsonValue,
      model: cred.model,
      finishedAt: now,
    },
  });

  return toVoiceSessionView(saved, now);
}

export async function abandonVoiceSession(
  user: SessionUser,
  sessionId: string,
  deps: VoiceServiceDeps = {}
): Promise<VoiceSessionView> {
  const now = deps.now ? deps.now() : new Date();
  const row = await loadOwnedVoiceSession(sessionId, user.id);
  if (row.status !== "ACTIVE") return toVoiceSessionView(row, now);
  const updated = await prisma.voiceSession.update({
    where: { id: row.id },
    data: { status: "ABANDONED", finishedAt: now },
  });
  return toVoiceSessionView(updated, now);
}
