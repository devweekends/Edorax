import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearModelCatalogCache, FALLBACK_MODELS, listProviderModels } from "../../../../src/services/ai/models.js";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  clearModelCatalogCache();
});

describe("listProviderModels", () => {
  it("parses OpenRouter models, excludes batch/image models, and groups Recommended and Free", async () => {
    const fetchImpl = vi.fn(async () =>
      json(200, {
        data: [
          {
            id: "google/gemini-3.5-flash-lite",
            name: "Google: Gemini 3.5 Flash Lite",
            supported_parameters: ["structured_outputs", "response_format"],
            pricing: { prompt: "0.0000001", completion: "0.0000004" },
          },
          {
            id: "google/gemini-3.5-flash-lite:batch",
            name: "Batch variant",
            supported_parameters: ["structured_outputs"],
          },
          {
            id: "google/gemini-image-gen",
            name: "Image model",
            supported_parameters: ["structured_outputs"],
          },
          {
            id: "meta-llama/llama-3.3-70b-instruct:free",
            name: "Meta: Llama 3.3 70B (free)",
            supported_parameters: ["response_format"],
            pricing: { prompt: "0", completion: "0" },
          },
          {
            id: "anthropic/claude-haiku-4.5",
            name: "Anthropic: Claude Haiku 4.5",
            supported_parameters: ["structured_outputs"],
            pricing: { prompt: "0.000001", completion: "0.000005" },
          },
        ],
      })
    );

    const catalog = await listProviderModels("OPENROUTER", { fetchImpl });
    expect(catalog.provider).toBe("OPENROUTER");
    expect(catalog.source).toBe("live");
    const ids = catalog.models.map((m) => m.id);
    expect(ids).toEqual([
      "google/gemini-3.5-flash-lite",
      "anthropic/claude-haiku-4.5",
      "meta-llama/llama-3.3-70b-instruct:free",
    ]);
    expect(catalog.models[0]).toMatchObject({ group: "Recommended", badge: "Fast" });
    expect(catalog.models[2]).toMatchObject({ group: "Free", badge: "Free" });
  });

  it("falls back to curated OpenRouter models when fetch fails", async () => {
    const catalog = await listProviderModels("OPENROUTER", { fetchImpl: async () => json(500, {}) });
    expect(catalog).toEqual({ provider: "OPENROUTER", source: "fallback", models: FALLBACK_MODELS.OPENROUTER });
  });

  it("returns fallback Gemini models without a key, and fetches live generateContent models with a key", async () => {
    const noKey = await listProviderModels("GEMINI");
    expect(noKey).toEqual({ provider: "GEMINI", source: "fallback", models: FALLBACK_MODELS.GEMINI });

    const fetchImpl = vi.fn(async () =>
      json(200, {
        models: [
          {
            name: "models/gemini-2.5-flash-lite",
            displayName: "Gemini 2.5 Flash-Lite",
            supportedGenerationMethods: ["generateContent"],
          },
          {
            name: "models/gemini-3.5-flash-lite",
            displayName: "Gemini 3.5 Flash Lite",
            supportedGenerationMethods: ["generateContent"],
          },
          {
            name: "models/text-embedding-004",
            displayName: "Text Embedding",
            supportedGenerationMethods: ["embedContent"],
          },
          { name: "models/lyria-3.5", displayName: "Lyria 3.5", supportedGenerationMethods: ["generateContent"] },
          { name: "models/genie-4", displayName: "Genie 4", supportedGenerationMethods: ["generateContent"] },
          { name: "models/nano-banana-pro-preview", displayName: "Nano Banana Pro", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-3.5-transcribe", displayName: "Gemini 3.5 Transcribe", supportedGenerationMethods: ["generateContent"] },
          { name: "models/deep-research-preview-04-2026", displayName: "Deep Research Preview", supportedGenerationMethods: ["generateContent"] },
          { name: "models/antigravity-preview-latest", displayName: "Antigravity Preview", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-3.1-pro-preview-customtools", displayName: "Custom Tools", supportedGenerationMethods: ["generateContent"] },
          {
            name: "models/gemini-2.5-pro",
            displayName: "Gemini 2.5 Pro",
            supportedGenerationMethods: ["generateContent"],
          },
        ],
      })
    );
    const live = await listProviderModels("GEMINI", { apiKey: "AIza-test-key", fetchImpl });
    expect(live.source).toBe("live");
    expect(live.models.map((m) => m.id)).toEqual(["gemini-3.5-flash-lite", "gemini-2.5-flash-lite", "gemini-2.5-pro"]);
    expect(live.models[0]).toMatchObject({ group: "Recommended", badge: "Fast" });
    expect(live.models[1]).toMatchObject({ group: "Other Gemini models", badge: null });
    expect(live.models[2]).toMatchObject({ group: "Other Gemini models", badge: null });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("generativelanguage.googleapis.com/v1beta/models");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIza-test-key");
  });

  it("returns fallback Anthropic models without a key, and fetches live Claude models with a key", async () => {
    const noKey = await listProviderModels("ANTHROPIC");
    expect(noKey).toEqual({ provider: "ANTHROPIC", source: "fallback", models: FALLBACK_MODELS.ANTHROPIC });

    const fetchImpl = vi.fn(async () =>
      json(200, {
        data: [
          { id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5", type: "model", created_at: "2026-01-01T00:00:00Z" },
        ],
        has_more: false,
        first_id: "claude-haiku-5-5",
        last_id: "claude-haiku-5-5",
      })
    );
    const live = await listProviderModels("ANTHROPIC", { apiKey: "sk-ant-test", fetchImpl });
    expect(live).toEqual({
      provider: "ANTHROPIC",
      source: "live",
      models: [{ id: "claude-haiku-5-5", label: "Claude Haiku 5.5", group: "Claude" }],
    });
  });
});
