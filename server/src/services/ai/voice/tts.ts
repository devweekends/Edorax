import { env, isVoiceTtsConfigured } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import type { VoiceTtsModelName, VoiceTtsVoiceName } from "../../../shared/voice/schema.js";
import { AppError } from "../../../utils/errors.js";
import { logger } from "../../../utils/logger.js";
import { parseEncryptionKey } from "../credential-crypto.js";
import { loadAiKeyForUse } from "../credentials.js";
import { releasePlatformCall, reservePlatformCall } from "../platform-usage.js";

/** For the whole call, retry included: the learner is waiting, and the browser voice can take over. */
const TTS_TIMEOUT_MS = 15_000;
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/wav",
  "audio/mpeg",
  "audio/ogg",
  "audio/mp4",
  "audio/webm",
]);

export type TtsAudioResult = {
  audio: Buffer;
  contentType: string;
};

/** `platform` is true when the platform's own key pays for the call, so it counts against the daily caps. */
type TtsBackend =
  | { kind: "gemini"; apiKey: string; platform: boolean }
  | { kind: "openai"; apiKey: string; platform: true }
  | { kind: "elevenlabs"; apiKey: string; platform: true };

function wrapPcmAsWav(pcm: Buffer, sampleRate = 24_000): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** The provider turned the request away before doing any work, so it was not billed. */
const NOT_BILLED_STATUS = new Set([401, 402, 403, 429]);

type UnbilledError = AppError & { unbilled?: boolean };

function providerFailure(status: number): AppError {
  const error: UnbilledError = new AppError("Voice synthesis failed.", 502, "TTS_UNAVAILABLE");
  if (NOT_BILLED_STATUS.has(status)) error.unbilled = true;
  return error;
}

/** Its own code, so the player stops waiting for a slow model instead of trying it for every sentence. */
function timeoutFailure(): AppError {
  return new AppError("Voice synthesis timed out.", 504, "TTS_TIMEOUT");
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}

async function fetchWithRetry(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  const signal = AbortSignal.timeout(TTS_TIMEOUT_MS);
  for (let attempt = 0; attempt < 2 && !signal.aborted; attempt += 1) {
    try {
      const response = await fetchImpl(url, { ...init, signal });
      if (response.status >= 500 && attempt === 0) continue;
      return response;
    } catch {
      if (attempt === 0) continue;
    }
  }
  if (signal.aborted) throw timeoutFailure();
  throw new AppError("Voice synthesis failed.", 502, "TTS_UNAVAILABLE");
}

async function resolveTtsBackend(userId: string, encryptionKey?: Buffer | null): Promise<TtsBackend | null> {
  const key = encryptionKey !== undefined ? encryptionKey : parseEncryptionKey(env.AI_KEY_ENCRYPTION_KEY);
  if (key) {
    const row = await prisma.aiCredential.findUnique({
      where: { userId },
      select: { provider: true },
    });
    if (row?.provider === "GEMINI") {
      const loaded = await loadAiKeyForUse(userId, { encryptionKey: key });
      return { kind: "gemini", apiKey: loaded.apiKey, platform: false };
    }
  }

  if (env.VOICE_TTS_PROVIDER === "gemini" && env.GEMINI_API_KEY) {
    return { kind: "gemini", apiKey: env.GEMINI_API_KEY, platform: true };
  }
  if (env.VOICE_TTS_PROVIDER === "openai" && env.OPENAI_API_KEY) {
    return { kind: "openai", apiKey: env.OPENAI_API_KEY, platform: true };
  }
  if (env.VOICE_TTS_PROVIDER === "elevenlabs" && env.ELEVENLABS_API_KEY) {
    return { kind: "elevenlabs", apiKey: env.ELEVENLABS_API_KEY, platform: true };
  }

  return null;
}

/** Returns true when Cloud TTS can run via platform config or the learner's saved Gemini BYOK key. */
export async function isVoiceTtsAvailable(userId: string, encryptionKey?: Buffer | null): Promise<boolean> {
  if (!env.VOICE_AI_ENABLED) return false;
  if (isVoiceTtsConfigured()) return true;
  const key = encryptionKey !== undefined ? encryptionKey : parseEncryptionKey(env.AI_KEY_ENCRYPTION_KEY);
  if (!key) return false;
  const row = await prisma.aiCredential.findUnique({ where: { userId }, select: { provider: true } });
  return row?.provider === "GEMINI";
}

const OPENAI_VOICE_MAP: Record<VoiceTtsVoiceName, string> = {
  Kore: "alloy",
  Puck: "echo",
  Zephyr: "nova",
  Aoede: "shimmer",
  Charon: "onyx",
  Fenrir: "fable",
  Leda: "coral",
  Orus: "ash",
};

/**
 * Server-side TTS synthesis for Read-Aloud and Voice AI replies.
 * Uses a learner's saved Gemini BYOK key first (without platform daily caps), or falls
 * back to the configured platform TTS provider under daily caps.
 */
export async function synthesizeVoiceSpeech(
  userId: string,
  text: string,
  deps: {
    fetchImpl?: typeof fetch;
    encryptionKey?: Buffer | null;
    voiceName?: VoiceTtsVoiceName;
    model?: VoiceTtsModelName;
  } = {}
): Promise<TtsAudioResult> {
  if (!env.VOICE_AI_ENABLED) {
    throw new AppError("Voice AI is turned off on this server.", 503, "VOICE_DISABLED");
  }

  const backend = await resolveTtsBackend(userId, deps.encryptionKey);
  if (!backend) {
    throw new AppError("Server TTS is not configured.", 501, "TTS_NOT_CONFIGURED");
  }

  // Only calls paid by the platform's own key count against per-learner and global daily caps.
  const reservationId = backend.platform
    ? await reservePlatformCall({
        userId,
        feature: "voice-tts",
        limits: {
          perUserDaily: env.VOICE_TTS_DAILY_LIMIT,
          globalDaily: env.VOICE_TTS_GLOBAL_DAILY_LIMIT,
          perMinute: 20,
          userMessage: "You reached today's limit for spoken replies. Reading the text still works. Try again tomorrow.",
          globalMessage: "Spoken replies are busy right now. Reading the text still works.",
        },
      })
    : null;
  try {
    return await synthesizeWithProvider(backend, text, deps);
  } catch (error) {
    if (reservationId && (error as UnbilledError).unbilled) await releasePlatformCall(reservationId);
    // The time can also run out while the audio is still arriving.
    throw isTimeout(error) ? timeoutFailure() : error;
  }
}

async function synthesizeWithProvider(
  backend: TtsBackend,
  text: string,
  deps: { fetchImpl?: typeof fetch; voiceName?: VoiceTtsVoiceName; model?: VoiceTtsModelName }
): Promise<TtsAudioResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;

  if (backend.kind === "gemini") {
    const ttsModel = !backend.platform && deps.model ? deps.model : env.GEMINI_TTS_MODEL;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(ttsModel)}:generateContent`;
    const response = await fetchWithRetry(fetchImpl, url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": backend.apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: deps.voiceName ?? env.GEMINI_TTS_VOICE,
              },
            },
          },
        },
      }),
    });

    if (!response.ok) {
      logger.warn(
        { provider: backend.kind, platform: backend.platform, status: response.status },
        "voice tts provider request failed"
      );
      throw providerFailure(response.status);
    }

    const body = (await response.json().catch((error: unknown) => {
      if (isTimeout(error)) throw error;
      return null;
    })) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }>;
        };
      }>;
    } | null;

    const inline = body?.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
    if (!inline?.data) {
      throw new AppError("Voice synthesis returned no audio.", 502, "TTS_UNAVAILABLE");
    }

    const rawBytes = Buffer.from(inline.data, "base64");
    const mime = (inline.mimeType ?? "audio/wav").toLowerCase();
    if (mime.includes("l16") || mime.includes("pcm")) {
      const rateMatch = /rate=(\d+)/.exec(mime);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24_000;
      return { audio: wrapPcmAsWav(rawBytes, sampleRate), contentType: "audio/wav" };
    }
    const rawType = (mime.split(";")[0] ?? "").trim();
    const safeContentType = ALLOWED_AUDIO_MIME_TYPES.has(rawType) ? rawType : "audio/wav";
    return { audio: rawBytes, contentType: safeContentType };
  }

  if (backend.kind === "openai") {
    const response = await fetchWithRetry(fetchImpl, "https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${backend.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: deps.voiceName ? OPENAI_VOICE_MAP[deps.voiceName] : env.OPENAI_TTS_VOICE,
        input: text,
        response_format: "mp3",
      }),
    });

    if (!response.ok) {
      logger.warn(
        { provider: backend.kind, platform: backend.platform, status: response.status },
        "voice tts provider request failed"
      );
      throw providerFailure(response.status);
    }
    const audio = Buffer.from(await response.arrayBuffer());
    return { audio, contentType: "audio/mpeg" };
  }

  if (backend.kind === "elevenlabs") {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(env.ELEVENLABS_VOICE_ID)}`;
    const response = await fetchWithRetry(fetchImpl, url, {
      method: "POST",
      headers: {
        "xi-api-key": backend.apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_turbo_v2_5",
      }),
    });

    if (!response.ok) {
      logger.warn(
        { provider: backend.kind, platform: backend.platform, status: response.status },
        "voice tts provider request failed"
      );
      throw providerFailure(response.status);
    }
    const audio = Buffer.from(await response.arrayBuffer());
    return { audio, contentType: "audio/mpeg" };
  }

  throw new AppError("Server TTS is not configured.", 501, "TTS_NOT_CONFIGURED");
}
