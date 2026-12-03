import { describe, expect, it, vi } from "vitest";
import {
  AiError,
  checkAnthropicKey,
  checkGeminiKey,
  checkOpenRouterKey,
  createChatCompletion,
  toAnthropicSchema,
} from "../../../../src/services/ai/openrouter.js";

const apiKey = "sk-or-v1-secret-value-for-tests-0000";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const reply = (content: string) => json(200, { choices: [{ message: { content } }] });

function timeoutError() {
  const error = new Error("The operation was aborted due to timeout");
  error.name = "TimeoutError";
  return error;
}

async function caught(promise: Promise<unknown>): Promise<AiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AiError);
    return error as AiError;
  }
  throw new Error("expected an AiError");
}

describe("checkOpenRouterKey", () => {
  it("calls GET /api/v1/key with the key as a bearer token", async () => {
    const fetchImpl = vi.fn(async () => json(200, { data: { limit_remaining: null, is_free_tier: true } }));
    await expect(checkOpenRouterKey(apiKey, { fetchImpl })).resolves.toEqual({ limitRemaining: null, isFreeTier: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/key");
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${apiKey}`);
  });

  it.each([
    [401, "AI_KEY_INVALID", 422],
    [402, "AI_OUT_OF_CREDIT", 402],
    [429, "AI_RATE_LIMITED", 429],
    [500, "AI_PROVIDER_ERROR", 502],
  ])("maps HTTP %i to %s", async (status, code, httpStatus) => {
    const error = await caught(checkOpenRouterKey(apiKey, { fetchImpl: async () => json(status, { error: { message: `bad ${apiKey}` } }) }));
    expect(error.code).toBe(code);
    expect(error.statusCode).toBe(httpStatus);
    expect(error.message).not.toContain(apiKey);
    expect(error.cause).toBeUndefined();
  });

  it("treats a key with no credit left as out of credit", async () => {
    const error = await caught(checkOpenRouterKey(apiKey, { fetchImpl: async () => json(200, { data: { limit_remaining: 0 } }) }));
    expect(error.code).toBe("AI_OUT_OF_CREDIT");
  });
});

describe("createChatCompletion", () => {
  const base = { apiKey, model: "test/model", messages: [{ role: "user" as const, content: "Hi" }], maxTokens: 50 };

  it("returns the trimmed reply", async () => {
    await expect(createChatCompletion({ ...base, fetchImpl: async () => reply("  Why?  ") })).resolves.toBe("Why?");
  });

  it("retries a timeout once and then succeeds", async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(timeoutError()).mockResolvedValueOnce(reply("Second try"));
    await expect(createChatCompletion({ ...base, fetchImpl })).resolves.toBe("Second try");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("gives up after a second timeout with a clear error", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(timeoutError());
    const error = await caught(createChatCompletion({ ...base, fetchImpl }));
    expect(error.code).toBe("AI_PROVIDER_TIMEOUT");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry an invalid key", async () => {
    const fetchImpl = vi.fn(async () => json(401, {}));
    const error = await caught(createChatCompletion({ ...base, fetchImpl }));
    expect(error.code).toBe("AI_KEY_INVALID");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("treats an empty reply as a provider error", async () => {
    const error = await caught(createChatCompletion({ ...base, fetchImpl: async () => reply("   ") }));
    expect(error.code).toBe("AI_PROVIDER_ERROR");
  });
});

describe("Anthropic provider", () => {
  const anthropicKey = "sk-ant-api03-secret-value-for-tests";

  it("checks a key with GET /v1/models", async () => {
    const fetchImpl = vi.fn(async () => json(200, { data: [], has_more: false, first_id: null, last_id: null }));
    await expect(checkAnthropicKey(anthropicKey, { fetchImpl })).resolves.toBeUndefined();
    const [url] = fetchImpl.mock.calls[0] as unknown as [string];
    expect(String(url)).toContain("https://api.anthropic.com/v1/models");
  });

  it.each([
    [401, "AI_KEY_INVALID"],
    [429, "AI_RATE_LIMITED"],
    [500, "AI_PROVIDER_ERROR"],
  ])("maps HTTP %i to %s without the key", async (status, code) => {
    const error = await caught(
      checkAnthropicKey(anthropicKey, { fetchImpl: async () => json(status, { type: "error", error: { type: "x", message: `bad ${anthropicKey}` } }) })
    );
    expect(error.code).toBe(code);
    expect(error.message).not.toContain(anthropicKey);
    expect(error.cause).toBeUndefined();
  });

  it("reports a low credit balance as out of credit", async () => {
    const error = await caught(
      checkAnthropicKey(anthropicKey, {
        fetchImpl: async () => json(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }),
      })
    );
    expect(error.code).toBe("AI_OUT_OF_CREDIT");
  });

  it("strips schema keywords structured outputs does not accept", () => {
    expect(toAnthropicSchema({ type: "array", maxItems: 4, items: { type: "integer", minimum: 0 } })).toEqual({ type: "array", items: { type: "integer" } });
  });

  it("returns the text reply for a chat completion", async () => {
    const fetchImpl = vi.fn(async () =>
      json(200, {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [{ type: "text", text: "  Why?  " }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      })
    );
    await expect(
      createChatCompletion({ provider: "ANTHROPIC", apiKey: anthropicKey, model: "claude-haiku-5-5", messages: [{ role: "user", content: "Hi" }], maxTokens: 50, fetchImpl })
    ).resolves.toBe("Why?");
  });
});

describe("Gemini and OpenRouter thinking-model support", () => {
  const geminiKey = "AIzaSy-secret-gemini-key-for-tests";

  it("checks a Gemini key with x-goog-api-key header and maps 401 to AI_KEY_INVALID", async () => {
    const okFetch = vi.fn(async () => json(200, { models: [] }));
    await expect(checkGeminiKey(geminiKey, { fetchImpl: okFetch })).resolves.toBeUndefined();
    const [url, init] = okFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(geminiKey);

    const bad = await caught(checkGeminiKey(geminiKey, { fetchImpl: async () => json(401, {}) }));
    expect(bad.code).toBe("AI_KEY_INVALID");
  });

  it("bumps max_tokens and sets reasoning_effort for gemini-3.5-flash-lite on GEMINI", async () => {
    const fetchImpl = vi.fn(async () => reply('{"correct":true,"why":"Good.","guidance":"Nice."}'));
    const out = await createChatCompletion({
      provider: "GEMINI",
      apiKey: geminiKey,
      model: "gemini-3.5-flash-lite",
      messages: [{ role: "user", content: "Grade this" }],
      maxTokens: 400,
      fetchImpl,
    });
    expect(out).toContain('"correct":true');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.max_tokens).toBeGreaterThanOrEqual(2048);
    expect(body.reasoning_effort).toBe("low");
  });

  it("bumps max_tokens, forwards reasoning.effort, and omits require_parameters on OPENROUTER", async () => {
    const fetchImpl = vi.fn(async () => reply('{"correct":true,"why":"Good.","guidance":"Nice."}'));
    await createChatCompletion({
      provider: "OPENROUTER",
      apiKey,
      model: "google/gemini-3.5-flash-lite",
      messages: [{ role: "user", content: "Grade this" }],
      maxTokens: 400,
      reasoningEffort: "low",
      responseFormat: { type: "json_schema", json_schema: { name: "g", schema: { type: "object" } } },
      fetchImpl,
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.max_tokens).toBeGreaterThanOrEqual(2048);
    expect(body.reasoning).toEqual({ effort: "low" });
    expect(body.provider).toBeUndefined();
  });

  it("preserves caller max_tokens on plain-text OPENROUTER calls without responseFormat or reasoningEffort", async () => {
    const fetchImpl = vi.fn(async () => reply("Why did you choose retries?"));
    await createChatCompletion({
      provider: "OPENROUTER",
      apiKey,
      model: "google/gemini-3.5-flash-lite",
      messages: [{ role: "user", content: "I built a retry queue." }],
      maxTokens: 250,
      fetchImpl,
    });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.max_tokens).toBe(250);
    expect(body.reasoning).toBeUndefined();
  });
});
