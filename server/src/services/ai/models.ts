import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { AiModelCatalog, AiModelOption } from "../../shared/api/ai.js";
import { OPENROUTER_BASE_URL, type AiProviderName } from "./openrouter.js";

const CACHE_TTL_OPENROUTER_MS = 30 * 60_000;
const CACHE_TTL_PRIVATE_MS = 15 * 60_000;
const FETCH_TIMEOUT_MS = 10_000;

export const FALLBACK_MODELS: Record<AiProviderName, AiModelOption[]> = {
  OPENROUTER: [
    { id: "google/gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", badge: "Fast", group: "Recommended" },
    { id: "google/gemini-3-flash-preview", label: "Gemini 3 Flash Preview", group: "Recommended" },
    { id: "google/gemini-2.5-flash-lite", label: "Gemini 2.5 Flash Lite", group: "Recommended" },
    { id: "openai/gpt-4o-mini", label: "GPT-4o mini", group: "Recommended" },
    { id: "anthropic/claude-haiku-4.5", label: "Claude Haiku 4.5", group: "Recommended" },
  ],
  GEMINI: [
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", badge: "Fast", group: "Recommended" },
    { id: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview", group: "Recommended" },
    { id: "gemini-3.1-flash-lite-preview", label: "Gemini 3.1 Flash Lite Preview", group: "Recommended" },
    { id: "gemini-flash-lite-latest", label: "Gemini Flash-Lite Latest", group: "Recommended" },
  ],
  ANTHROPIC: [
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", badge: "Fast", group: "Claude" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", group: "Claude" },
  ],
};

const OPENROUTER_RECOMMENDED_IDS = [
  "google/gemini-3.5-flash-lite",
  "google/gemini-3-flash-preview",
  "google/gemini-3.1-flash-lite-preview",
  "google/gemini-2.5-flash-lite",
  "openai/gpt-4o-mini",
  "anthropic/claude-haiku-4.5",
  "anthropic/claude-sonnet-4.5",
];

const GEMINI_RECOMMENDED_IDS = [
  "gemini-3.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.1-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
];

const EXCLUDED_MODEL_RE =
  /(image|audio|embed|whisper|tts|moderation|veo|imagen|realtime|aqa|bison|gecko|robotics|computer-use|lyria|genie|nano-banana|transcribe|deep-research|antigravity|customtools)/i;

type CacheEntry = { expiresAt: number; catalog: AiModelCatalog };
const catalogCache = new Map<string, CacheEntry>();

export function clearModelCatalogCache(): void {
  catalogCache.clear();
}

function keyFingerprint(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex").slice(0, 12);
}

const openRouterModelsSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string().optional(),
      supported_parameters: z.array(z.string()).optional(),
      pricing: z
        .object({
          prompt: z.union([z.string(), z.number()]).optional(),
          completion: z.union([z.string(), z.number()]).optional(),
        })
        .optional(),
    })
  ),
});

const geminiModelsSchema = z.object({
  models: z
    .array(
      z.object({
        name: z.string(),
        displayName: z.string().optional(),
        supportedGenerationMethods: z.array(z.string()).optional(),
      })
    )
    .optional()
    .default([]),
});

function isZeroPrice(value: string | number | undefined): boolean {
  if (value === undefined) return false;
  return Number(value) === 0;
}

async function fetchOpenRouterModels(fetchImpl: typeof fetch): Promise<AiModelCatalog> {
  const response = await fetchImpl(`${OPENROUTER_BASE_URL}/models`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`OpenRouter HTTP ${response.status}`);
  const parsed = openRouterModelsSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error("Invalid OpenRouter model catalog");

  const textModels = parsed.data.data.filter((item) => {
    if (item.id.endsWith(":batch") || EXCLUDED_MODEL_RE.test(item.id)) return false;
    const params = item.supported_parameters;
    if (!params) return true;
    return params.includes("response_format") || params.includes("structured_outputs");
  });

  const byId = new Map(textModels.map((item) => [item.id, item] as const));
  const used = new Set<string>();
  const models: AiModelOption[] = [];

  for (const id of OPENROUTER_RECOMMENDED_IDS) {
    const found = byId.get(id);
    if (!found) continue;
    used.add(id);
    const label = (found.name ?? id).replace(/^[^:]+:\s*/, "");
    models.push({
      id,
      label,
      badge: id === "google/gemini-3.5-flash-lite" ? "Fast" : null,
      group: "Recommended",
    });
  }

  const freeModels = textModels
    .filter(
      (item) =>
        !used.has(item.id) &&
        (item.id.endsWith(":free") ||
          (isZeroPrice(item.pricing?.prompt) && isZeroPrice(item.pricing?.completion)))
    )
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id))
    .slice(0, 25);

  for (const item of freeModels) {
    used.add(item.id);
    models.push({
      id: item.id,
      label: (item.name ?? item.id).replace(/^[^:]+:\s*/, ""),
      badge: "Free",
      group: "Free",
    });
  }

  const others = textModels
    .filter((item) => !used.has(item.id))
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id))
    .slice(0, 100);

  for (const item of others) {
    models.push({
      id: item.id,
      label: (item.name ?? item.id).replace(/^[^:]+:\s*/, ""),
      group: "Other models",
    });
  }

  if (models.length === 0) throw new Error("Empty OpenRouter model catalog");
  return { provider: "OPENROUTER", source: "live", models };
}

async function fetchGeminiModels(apiKey: string, fetchImpl: typeof fetch): Promise<AiModelCatalog> {
  const response = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", {
    method: "GET",
    headers: { "x-goog-api-key": apiKey, Accept: "application/json" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
  const parsed = geminiModelsSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error("Invalid Gemini model catalog");

  const entries = parsed.data.models
    .filter((m) => {
      const id = m.name.replace(/^models\//, "");
      if (EXCLUDED_MODEL_RE.test(id)) return false;
      return !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent");
    })
    .map((m) => {
      const id = m.name.replace(/^models\//, "");
      const recIndex = GEMINI_RECOMMENDED_IDS.indexOf(id);
      const isRecommended = recIndex !== -1;
      return {
        id,
        label: m.displayName?.trim() || id,
        badge: id === "gemini-3.5-flash-lite" ? "Fast" : null,
        group: isRecommended ? "Recommended" : "Other Gemini models",
        rank: isRecommended ? recIndex : GEMINI_RECOMMENDED_IDS.length,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id));

  if (entries.length === 0) throw new Error("Empty Gemini model catalog");
  return {
    provider: "GEMINI",
    source: "live",
    models: entries.map(({ rank: _rank, ...option }) => option),
  };
}

async function fetchAnthropicModels(apiKey: string, fetchImpl: typeof fetch): Promise<AiModelCatalog> {
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: FETCH_TIMEOUT_MS, fetch: fetchImpl });
  const page = await client.models.list({ limit: 50 });
  const models: AiModelOption[] = page.data.map((m) => ({
    id: m.id,
    label: m.display_name || m.id,
    group: "Claude",
  }));
  if (models.length === 0) throw new Error("Empty Anthropic model catalog");
  return { provider: "ANTHROPIC", source: "live", models };
}

/**
 * Lists selectable models for a learner's provider, using live provider APIs
 * when available and falling back to curated defaults without failing.
 */
export async function listProviderModels(
  provider: AiProviderName,
  options: { apiKey?: string; fetchImpl?: typeof fetch; now?: number } = {}
): Promise<AiModelCatalog> {
  const fallback: AiModelCatalog = { provider, source: "fallback", models: FALLBACK_MODELS[provider] };
  if (provider !== "OPENROUTER" && !options.apiKey) {
    return fallback;
  }

  const now = options.now ?? Date.now();
  const useCache = !options.fetchImpl;
  const cacheKey = provider === "OPENROUTER" ? "OPENROUTER" : `${provider}:${keyFingerprint(options.apiKey!)}`;

  if (useCache) {
    const cached = catalogCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.catalog;
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    let catalog: AiModelCatalog;
    if (provider === "OPENROUTER") {
      catalog = await fetchOpenRouterModels(fetchImpl);
    } else if (provider === "GEMINI") {
      catalog = await fetchGeminiModels(options.apiKey!, fetchImpl);
    } else {
      catalog = await fetchAnthropicModels(options.apiKey!, fetchImpl);
    }
    if (useCache) {
      const ttl = provider === "OPENROUTER" ? CACHE_TTL_OPENROUTER_MS : CACHE_TTL_PRIVATE_MS;
      catalogCache.set(cacheKey, { expiresAt: now + ttl, catalog });
    }
    return catalog;
  } catch {
    return fallback;
  }
}
