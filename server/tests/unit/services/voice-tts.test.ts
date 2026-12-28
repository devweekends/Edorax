import { beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.fn<() => Promise<{ provider: string } | null>>();
const loadAiKeyForUse = vi.fn<() => Promise<{ provider: string; apiKey: string; model: string | null }>>();
const reservePlatformCall = vi.fn<() => Promise<string>>(async () => "res-tts-1");
const releasePlatformCall = vi.fn<() => Promise<void>>(async () => undefined);

vi.mock("../../../src/utils/logger.js", () => ({
  logger: { warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../src/db/prisma.js", () => ({
  prisma: {
    aiCredential: { findUnique },
  },
}));
vi.mock("../../../src/services/ai/credentials.js", () => ({
  loadAiKeyForUse,
}));
vi.mock("../../../src/services/ai/platform-usage.js", () => ({
  reservePlatformCall,
  releasePlatformCall,
}));

const { env } = await import("../../../src/config/env.js");
const { isVoiceTtsAvailable, synthesizeVoiceSpeech } = await import("../../../src/services/ai/voice/tts.js");

const TEST_ENC_KEY = Buffer.alloc(32, 7);
const savedEnv: Record<string, unknown> = {};
const ENV_KEYS = [
  "VOICE_AI_ENABLED",
  "VOICE_TTS_PROVIDER",
  "GEMINI_API_KEY",
  "GEMINI_TTS_MODEL",
  "GEMINI_TTS_VOICE",
  "OPENAI_API_KEY",
] as const;

function pcmResponse() {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: Buffer.from([1, 2, 3, 4]).toString("base64") } }],
          },
        },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv[key] = (env as Record<string, unknown>)[key];
  (env as Record<string, unknown>).VOICE_AI_ENABLED = true;
  (env as Record<string, unknown>).VOICE_TTS_PROVIDER = "none";
  (env as Record<string, unknown>).GEMINI_API_KEY = undefined;
  (env as Record<string, unknown>).OPENAI_API_KEY = undefined;
  findUnique.mockReset();
  loadAiKeyForUse.mockReset();
  reservePlatformCall.mockClear();
  releasePlatformCall.mockClear();
});

import { afterEach } from "vitest";
afterEach(() => {
  for (const key of ENV_KEYS) (env as Record<string, unknown>)[key] = savedEnv[key];
});

describe("Cloud TTS BYOK support", () => {
  it("reports availability for saved Gemini BYOK even when platform TTS is unconfigured", async () => {
    findUnique.mockResolvedValueOnce({ provider: "GEMINI" });
    await expect(isVoiceTtsAvailable("user-1", TEST_ENC_KEY)).resolves.toBe(true);

    findUnique.mockResolvedValueOnce({ provider: "OPENROUTER" });
    await expect(isVoiceTtsAvailable("user-1", TEST_ENC_KEY)).resolves.toBe(false);

    (env as Record<string, unknown>).VOICE_TTS_PROVIDER = "gemini";
    (env as Record<string, unknown>).GEMINI_API_KEY = "platform-gemini-key";
    await expect(isVoiceTtsAvailable("user-1", TEST_ENC_KEY)).resolves.toBe(true);
  });

  it("synthesizes speech with learner Gemini BYOK key without reserving platform quota", async () => {
    findUnique.mockResolvedValueOnce({ provider: "GEMINI" });
    loadAiKeyForUse.mockResolvedValueOnce({
      provider: "GEMINI",
      apiKey: "user-gemini-byok-secret",
      model: null,
    });

    const fetchMock = vi.fn(async () => pcmResponse());
    const result = await synthesizeVoiceSpeech("user-1", "Hello from BYOK.", {
      fetchImpl: fetchMock as unknown as typeof fetch,
      encryptionKey: TEST_ENC_KEY,
    });

    expect(reservePlatformCall).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("user-gemini-byok-secret");
    expect(result.contentType).toBe("audio/wav");
    expect(result.audio.subarray(0, 4).toString("ascii")).toBe("RIFF");
  });

  it("falls back to platform TTS and reserves platform quota when BYOK is non-Gemini", async () => {
    (env as Record<string, unknown>).VOICE_TTS_PROVIDER = "gemini";
    (env as Record<string, unknown>).GEMINI_API_KEY = "platform-gemini-key";
    findUnique.mockResolvedValueOnce({ provider: "OPENROUTER" });

    const fetchMock = vi.fn(async () => pcmResponse());
    const result = await synthesizeVoiceSpeech("user-1", "Hello from platform.", {
      fetchImpl: fetchMock as unknown as typeof fetch,
      encryptionKey: TEST_ENC_KEY,
    });

    expect(reservePlatformCall).toHaveBeenCalledTimes(1);
    expect(loadAiKeyForUse).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("platform-gemini-key");
    expect(result.contentType).toBe("audio/wav");
  });

  it("forwards custom voiceName to Gemini prebuiltVoiceConfig when requested", async () => {
    findUnique.mockResolvedValueOnce({ provider: "GEMINI" });
    loadAiKeyForUse.mockResolvedValueOnce({
      provider: "GEMINI",
      apiKey: "user-gemini-byok-secret",
      model: null,
    });

    const fetchMock = vi.fn(async () => pcmResponse());
    await synthesizeVoiceSpeech("user-1", "Testing Aoede.", {
      fetchImpl: fetchMock as unknown as typeof fetch,
      encryptionKey: TEST_ENC_KEY,
      voiceName: "Aoede",
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const parsed = JSON.parse(init.body as string) as {
      generationConfig: { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } } };
    };
    expect(parsed.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Aoede");
  });

  it("uses custom model in the Gemini TTS endpoint URL when provided", async () => {
    findUnique.mockResolvedValueOnce({ provider: "GEMINI" });
    loadAiKeyForUse.mockResolvedValueOnce({
      provider: "GEMINI",
      apiKey: "user-gemini-byok-secret",
      model: null,
    });

    const fetchMock = vi.fn(async () => pcmResponse());
    await synthesizeVoiceSpeech("user-1", "Testing Pro TTS.", {
      fetchImpl: fetchMock as unknown as typeof fetch,
      encryptionKey: TEST_ENC_KEY,
      model: "gemini-2.5-pro-preview-tts",
    });

    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/models/gemini-2.5-pro-preview-tts:generateContent");
  });

  it("ignores client model override on platform TTS and uses env.GEMINI_TTS_MODEL", async () => {
    (env as Record<string, unknown>).VOICE_TTS_PROVIDER = "gemini";
    (env as Record<string, unknown>).GEMINI_API_KEY = "platform-gemini-key";
    (env as Record<string, unknown>).GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";
    findUnique.mockResolvedValueOnce(null);

    const fetchMock = vi.fn(async () => pcmResponse());
    await synthesizeVoiceSpeech("user-1", "Testing platform cap.", {
      fetchImpl: fetchMock as unknown as typeof fetch,
      encryptionKey: TEST_ENC_KEY,
      model: "gemini-2.5-pro-preview-tts",
    });

    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/models/gemini-2.5-flash-preview-tts:generateContent");
    expect(url).not.toContain("gemini-2.5-pro-preview-tts");
  });

  it("normalizes unexpected non-audio upstream mimeType to audio/wav", async () => {
    findUnique.mockResolvedValueOnce({ provider: "GEMINI" });
    loadAiKeyForUse.mockResolvedValueOnce({
      provider: "GEMINI",
      apiKey: "user-gemini-byok-secret",
      model: null,
    });

    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { mimeType: "text/html; charset=utf-8", data: Buffer.from([1, 2, 3, 4]).toString("base64") } }],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
    );

    const result = await synthesizeVoiceSpeech("user-1", "Safe mime check.", {
      fetchImpl: fetchMock as unknown as typeof fetch,
      encryptionKey: TEST_ENC_KEY,
    });

    expect(result.contentType).toBe("audio/wav");
  });

  describe("slow providers", () => {
    afterEach(() => vi.restoreAllMocks());

    function useByok() {
      findUnique.mockResolvedValueOnce({ provider: "GEMINI" });
      loadAiKeyForUse.mockResolvedValueOnce({ provider: "GEMINI", apiKey: "user-key", model: null });
    }

    it("gives up once the time is used, without a second attempt", async () => {
      const time = new AbortController();
      vi.spyOn(AbortSignal, "timeout").mockReturnValue(time.signal);
      useByok();
      const fetchMock = vi.fn(async () => {
        time.abort(new DOMException("timed out", "TimeoutError"));
        throw time.signal.reason;
      });
      await expect(
        synthesizeVoiceSpeech("user-1", "Slow.", { fetchImpl: fetchMock as unknown as typeof fetch, encryptionKey: TEST_ENC_KEY })
      ).rejects.toMatchObject({ statusCode: 504, code: "TTS_TIMEOUT" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("reports a timeout that happens while the audio is arriving", async () => {
      useByok();
      const response = { ok: true, status: 200, json: async () => Promise.reject(new DOMException("timed out", "TimeoutError")) };
      await expect(
        synthesizeVoiceSpeech("user-1", "Slow.", { fetchImpl: (async () => response) as unknown as typeof fetch, encryptionKey: TEST_ENC_KEY })
      ).rejects.toMatchObject({ statusCode: 504, code: "TTS_TIMEOUT" });
    });

    it("still retries a failure that comes back quickly", async () => {
      useByok();
      const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(pcmResponse());
      const result = await synthesizeVoiceSpeech("user-1", "Retry.", { fetchImpl: fetchMock, encryptionKey: TEST_ENC_KEY });
      expect(result.contentType).toBe("audio/wav");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
