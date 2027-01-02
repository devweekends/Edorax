import { meterUsage } from "../../learning-subscription.js";
import { env } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import type { Prisma } from "../../../generated/prisma/index.js";
import type { VoiceLiveTokenResponse, VoiceSessionView } from "../../../shared/voice/api.js";
import { VOICE_MODE_META, voiceModeFromPrisma } from "../../../shared/voice/modes.js";
import {
  VOICE_LIMITS,
  VoiceBoardSchema,
  VoiceTranscriptSchema,
  type VoiceLiveTokenInput,
  type VoiceSyncTurnsInput,
  type VoiceTurn,
} from "../../../shared/voice/schema.js";
import type { SessionUser } from "../../../types/auth.js";
import { AppError, BadRequestError } from "../../../utils/errors.js";
import { logger } from "../../../utils/logger.js";
import { parseEncryptionKey } from "../credential-crypto.js";
import { releasePlatformCall, reservePlatformCall, type PlatformLimits } from "../platform-usage.js";
import { findUserGeminiVoicePurpose, loadUserGeminiVoiceKey } from "./gemini-key.js";
import { buildVoiceLiveSystemPrompt, type VoicePromptContext } from "./prompts.js";
import { loadOwnedVoiceSession, loadTrustedVoiceContext, toVoiceSessionView } from "./service.js";

const LIVE_TOKEN_TIMEOUT_MS = 15_000;
const LIVE_TOKEN_TTL_MS = 15 * 60 * 1000;
const LIVE_TRANSCRIBE_MODEL = "gemini-3.5-transcribe-live";
const LIVE_LANGUAGE_CODES = ["en-PK", "en-IN", "en-US"] as const;
const CORE_VOICE_VOCABULARY = [
  "load balancer",
  "load balancers",
  "caching",
  "Redis",
  "horizontal scaling",
  "vertical scaling",
  "database",
  "PostgreSQL",
  "sharding",
  "replication",
  "microservices",
  "rate limiter",
  "latency",
  "throughput",
  "reverse proxy",
  "health check",
  "failover",
  "bottleneck",
  "idempotency",
  "ACID",
  "SQL",
  "CDN",
  "DNS",
  "HTTP",
  "REST",
  "API",
  "RAG",
  "servers",
  "traffic",
  "Edorax",
] as const;

function buildVoiceCustomVocabulary(title: string, topic: string | null): string[] {
  const seen = new Set<string>();
  const vocab: string[] = [];
  const pushTerm = (term: string) => {
    const cleaned = term.trim();
    if (cleaned.length < 2) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    vocab.push(cleaned);
  };
  for (const term of CORE_VOICE_VOCABULARY) pushTerm(term);
  const rawContext = `${title} ${topic ?? ""}`;
  for (const token of rawContext.split(/[^a-zA-Z0-9_-]+/)) {
    if (token.length >= 3 && vocab.length < 60) {
      pushTerm(token);
    }
  }
  return vocab;
}

export function liveSocketBase(version: "v1alpha" | "v1beta") {
  return "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage." + version +
    ".GenerativeService.BidiGenerateContentConstrained";
}
const LIVE_WS_BASE_URL = liveSocketBase("v1alpha");

const UPDATE_BOARD_TOOL = {
  name: "update_board",
  description:
    "Update the learner's visual board while you speak. Choose diagram for architecture flows, code for code snippets, terminal for commands and output, or notes for short key points.",
  behavior: "NON_BLOCKING",
  parameters: {
    type: "OBJECT",
    properties: {
      kind: { type: "STRING", enum: ["diagram", "code", "terminal", "notes"] },
      title: { type: "STRING" },
      nodes: { type: "ARRAY", items: { type: "STRING" } },
      highlightIndex: { type: "INTEGER" },
      caption: { type: "STRING" },
      lines: { type: "ARRAY", items: { type: "STRING" } },
      items: { type: "ARRAY", items: { type: "STRING" } },
    },
    required: ["kind", "title"],
  },
} as const;

export type VoiceLiveDeps = {
  fetchImpl?: typeof fetch;
  encryptionKey?: Buffer | null;
  now?: () => Date;
};

function voiceLivePlatformLimits(): PlatformLimits {
  return {
    perUserDaily: env.VOICE_AI_DAILY_TURNS_LIMIT,
    globalDaily: env.VOICE_AI_GLOBAL_DAILY_LIMIT,
    perMinute: 12,
    userMessage: "You reached your daily voice AI limit. Add your own AI key in settings or try again tomorrow.",
    globalMessage: "Voice AI is busy right now. Add your own AI key in settings or try again later.",
  };
}

export async function isVoiceLiveAvailable(
  userId: string,
  encryptionKey?: Buffer | null
): Promise<boolean> {
  if (!env.VOICE_AI_ENABLED || !env.VOICE_LIVE_ENABLED) return false;
  if (env.GEMINI_API_KEY) return true;
  const key = encryptionKey !== undefined ? encryptionKey : parseEncryptionKey(env.AI_KEY_ENCRYPTION_KEY);
  if (!key) return false;
  return (await findUserGeminiVoicePurpose(userId, key)) !== null;
}

/** One live session streams audio for the whole call, so it has caps of its own on top of the voice turn cap. */
function voiceLiveSessionLimits(): PlatformLimits {
  return {
    perUserDaily: env.VOICE_LIVE_DAILY_LIMIT,
    globalDaily: env.VOICE_LIVE_GLOBAL_DAILY_LIMIT,
    perMinute: 4,
    userMessage: "You reached today's limit for live voice calls. Typed and recorded replies still work. Try again tomorrow.",
    globalMessage: "Live voice is busy right now. Typed and recorded replies still work.",
  };
}

async function releaseAll(ids: string[]): Promise<void> {
  for (const id of ids) await releasePlatformCall(id);
}

async function resolveLiveGeminiKey(
  userId: string,
  deps: VoiceLiveDeps,
  now: Date,
  ownKeyOnly = false
): Promise<{ apiKey: string; reservationIds: string[] }> {
  const loaded = await loadUserGeminiVoiceKey(userId, deps.encryptionKey);
  if (loaded) {
    return { apiKey: loaded.apiKey, reservationIds: [] };
  }

  if (ownKeyOnly) {
    throw new AppError("Add your Gemini key in Settings to start the live tutor.", 403, "TUTOR_KEY_REQUIRED");
  }
  if (env.GEMINI_API_KEY) {
    const liveId = await reservePlatformCall({ userId, feature: "voice-live", limits: voiceLiveSessionLimits() }, now);
    try {
      const turnId = await reservePlatformCall({ userId, feature: "voice-ai", limits: voiceLivePlatformLimits() }, now);
      return { apiKey: env.GEMINI_API_KEY, reservationIds: [liveId, turnId] };
    } catch (error) {
      await releasePlatformCall(liveId);
      throw error;
    }
  }

  throw new AppError("Live voice streaming is not configured on this server.", 501, "VOICE_LIVE_NOT_CONFIGURED");
}

async function fetchWithRetry(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(LIVE_TOKEN_TIMEOUT_MS) });
      if (res.status >= 500 && attempt === 0) continue;
      return res;
    } catch {
      if (attempt === 0) continue;
    }
  }
  throw new AppError("Could not start live voice session right now. Falling back to standard mode.", 502, "VOICE_LIVE_UNAVAILABLE");
}

/**
 * Mints a single-use, short-lived Gemini Live ephemeral token with systemInstruction,
 * server-only rubrics, consistent voiceName, and async update_board tool locked server-side.
 * Neither the API key nor private rubrics ever reach the browser.
 */
export async function mintVoiceLiveToken(
  user: SessionUser,
  sessionId: string,
  input: VoiceLiveTokenInput = {},
  deps: VoiceLiveDeps = {}
): Promise<VoiceLiveTokenResponse> {
  if (!env.VOICE_AI_ENABLED || !env.VOICE_LIVE_ENABLED) {
    throw new AppError("Live voice streaming is disabled on this server.", 501, "VOICE_LIVE_NOT_CONFIGURED");
  }

  const now = deps.now ? deps.now() : new Date();
  const row = await loadOwnedVoiceSession(sessionId, user.id);
  if (row.status !== "ACTIVE") {
    throw new BadRequestError("This voice session is already finished.", "VOICE_SESSION_CLOSED");
  }
  const view = toVoiceSessionView(row, now);
  if (view.limitReached) {
    throw new BadRequestError("This voice session reached its turn or time limit.", "VOICE_LIMIT_REACHED");
  }

  const mode = voiceModeFromPrisma(row.mode);
  const meta = VOICE_MODE_META[mode];
  const trusted = await loadTrustedVoiceContext(user, {
    courseId: row.courseId,
    chapterId: row.chapterId,
    blockId: row.blockId,
    assignedInterviewId: row.assignedInterviewId,
  });

  const combinedContext = [row.promptContext, trusted.blockPromptContext].filter(Boolean).join("\n\n") || null;
  const promptCtx: VoicePromptContext = {
    mode,
    title: row.title,
    topic: row.topic,
    promptContext: combinedContext,
    chapterText: trusted.chapterText,
    privateRubric: trusted.privateRubric,
    interviewerRole: trusted.interviewerRole,
    interviewerName: trusted.interviewerName,
    mentorInstructions: trusted.mentorInstructions,
    focus: [],
    turnCount: row.turnCount,
    maxTurns: row.maxTurns,
  };

  const systemPrompt = buildVoiceLiveSystemPrompt(promptCtx);
  const voiceName = input.voiceName ?? env.GEMINI_TTS_VOICE ?? "Kore";
  const model = env.GEMINI_LIVE_MODEL;
  // A token never outlives the session's own time budget (plus a short grace), so re-minting
  // tokens cannot stretch a call past the time limit.
  const remainingMs = row.maxDurationSeconds * 1000 - (now.getTime() - row.createdAt.getTime());
  const expiresAt = new Date(now.getTime() + Math.min(LIVE_TOKEN_TTL_MS, remainingMs + 30_000)).toISOString();

  const metered = mode === "learn-new" && await meterUsage(prisma, user.id, "tutor", row.id, true);
  const cred = await resolveLiveGeminiKey(user.id, deps, now, metered);
  const fetchImpl = deps.fetchImpl ?? fetch;

  const setupPayload: Record<string, unknown> = {
    model: `models/${model}`,
    systemInstruction: { parts: [{ text: systemPrompt }] },
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
    realtimeInputConfig: {
      automaticActivityDetection: {
        startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
        endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
        prefixPaddingMs: 300,
        silenceDurationMs: 2200,
      },
    },
    contextWindowCompression: {
      triggerTokens: 32000,
      slidingWindow: {
        targetTokens: 16000,
      },
    },
    sessionResumption: input.resumeHandle ? { handle: input.resumeHandle } : {},
    inputAudioTranscription: {
      mode: "smart",
      languageCodes: [...LIVE_LANGUAGE_CODES],
    },
    outputAudioTranscription: {},
  };
  if (meta.supportsBoard) {
    setupPayload.tools = [{ functionDeclarations: [UPDATE_BOARD_TOOL] }];
  }

  const transcribeSetupPayload: Record<string, unknown> = {
    model: `models/${LIVE_TRANSCRIBE_MODEL}`,
    generationConfig: {
      responseModalities: ["TEXT"],
      speechConfig: {
        voiceConfig: {},
      },
    },
    inputAudioTranscription: {
      mode: "verbatim",
      languageCodes: [...LIVE_LANGUAGE_CODES],
      customVocabulary: buildVoiceCustomVocabulary(row.title, row.topic),
    },
  };

  let res: Response;
  let transcribeRes: Response | null = null;
  try {
    const [primaryResult, transcribeResult] = await Promise.all([
      fetchWithRetry(fetchImpl, "https://generativelanguage.googleapis.com/v1alpha/auth_tokens", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cred.apiKey,
        },
        body: JSON.stringify({
          uses: 1,
          expireTime: expiresAt,
          bidiGenerateContentSetup: setupPayload,
        }),
      }),
      fetchImpl("https://generativelanguage.googleapis.com/v1alpha/auth_tokens", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cred.apiKey,
        },
        signal: AbortSignal.timeout(LIVE_TOKEN_TIMEOUT_MS),
        body: JSON.stringify({
          uses: 1,
          expireTime: expiresAt,
          bidiGenerateContentSetup: transcribeSetupPayload,
        }),
      }).catch(() => null),
    ]);
    res = primaryResult;
    transcribeRes = transcribeResult;
  } catch (err) {
    await releaseAll(cred.reservationIds);
    throw err;
  }

  if (!res.ok) {
    await releaseAll(cred.reservationIds);
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    logger.warn({ status: res.status, model, detail }, "[voice-live] failed to mint ephemeral token");
    throw new AppError(
      res.status === 401 || res.status === 403
        ? "Gemini rejected your API key for live voice. Check your key in Settings."
        : "Could not initialize Gemini Live voice right now. Check your Gemini key and quota.",
      502,
      "VOICE_LIVE_UNAVAILABLE"
    );
  }

  const parsed = (await res.json().catch(() => null)) as { name?: string } | null;
  const token = parsed?.name?.trim();
  if (!token) {
    await releaseAll(cred.reservationIds);
    throw new AppError("Live voice token response was incomplete.", 502, "VOICE_LIVE_UNAVAILABLE");
  }

  let transcribeToken: string | undefined;
  if (transcribeRes?.ok) {
    const parsedStt = (await transcribeRes.json().catch(() => null)) as { name?: string } | null;
    const candidate = parsedStt?.name?.trim();
    if (candidate) transcribeToken = candidate;
  }

  if (metered) {
    const charged = await prisma.$transaction((tx) => meterUsage(tx, user.id, "tutor", row.id));
    if (!charged) throw new AppError("Your subscription expired. Please retry.", 409, "PERIOD_ENDED");
  }

  const openingLine = view.transcript[0]?.content ?? meta.openingFallback;
  return {
    token,
    model,
    wsUrl: `${LIVE_WS_BASE_URL}?access_token=${encodeURIComponent(token)}`,
    ...(transcribeToken
      ? {
          transcribeModel: LIVE_TRANSCRIBE_MODEL,
          transcribeWsUrl: `${LIVE_WS_BASE_URL}?access_token=${encodeURIComponent(transcribeToken)}`,
        }
      : {}),
    voiceName,
    expiresAt,
    openingPrompt: input.resumeHandle
      ? ""
      : `Greet the learner warmly and say this opening line naturally, then stop and wait silently for them to reply: "${openingLine}"`,
  };
}

/**
 * Persists finalized text turns and board updates produced during a Gemini Live call
 * into PostgreSQL so session history, turn caps, and end-of-session summaries stay in sync.
 */
export async function syncVoiceLiveTurns(
  user: SessionUser,
  sessionId: string,
  input: VoiceSyncTurnsInput,
  deps: VoiceLiveDeps = {}
): Promise<VoiceSessionView> {
  const now = deps.now ? deps.now() : new Date();
  const row = await loadOwnedVoiceSession(sessionId, user.id);
  if (row.status !== "ACTIVE") {
    throw new BadRequestError("This voice session is already finished.", "VOICE_SESSION_CLOSED");
  }

  const parsedExisting = VoiceTranscriptSchema.safeParse(row.transcript);
  const existing: VoiceTurn[] = parsedExisting.success ? parsedExisting.data : [];
  const nextTranscript = [...existing];
  let addedUserTurns = 0;

  // A transcript cannot grow without limit: it is stored, and it is sent to the model when the
  // session is summarised. Past the caps, further turns are dropped and the call carries on.
  const maxEntries = Math.max(60, row.maxTurns * 6);
  let totalChars = existing.reduce((sum, t) => sum + t.content.length, 0);

  for (const turn of input.turns) {
    const cleaned = turn.content.replace(/[\u2014\u2013]/g, ", ").trim();
    if (!cleaned) continue;
    if (nextTranscript.length >= maxEntries || totalChars + cleaned.length > VOICE_LIMITS.transcriptCharsMax) break;
    totalChars += cleaned.length;
    const prev = nextTranscript.at(-1);
    if (prev && prev.role === turn.role && prev.content === cleaned) {
      continue;
    }
    nextTranscript.push({ ...turn, content: cleaned });
    if (turn.role === "user") addedUserTurns += 1;
  }

  const nextBoard =
    input.board !== undefined
      ? input.board
      : row.board && VoiceBoardSchema.safeParse(row.board).success
        ? VoiceBoardSchema.parse(row.board)
        : null;

  const updated = await prisma.voiceSession.update({
    where: { id: row.id },
    data: {
      transcript: nextTranscript as unknown as Prisma.InputJsonValue,
      board: (nextBoard ?? undefined) as Prisma.InputJsonValue | undefined,
      turnCount: Math.min(row.maxTurns, row.turnCount + addedUserTurns),
      model: env.GEMINI_LIVE_MODEL,
    },
  });

  return toVoiceSessionView(updated, now);
}
