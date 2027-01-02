import { VOICE_LIMITS } from "@/shared/voice/schema";

export const MAX_CACHED_CLIPS = 24;
export const MAX_TTS_CHARS = VOICE_LIMITS.ttsTextMax;
export const PREFETCH_COOLDOWN_MS = 30_000;

/** Error thrown when server Cloud TTS fails, carrying HTTP status, code, and permanence. */
export class CloudTtsError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly permanent: boolean;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "CloudTtsError";
    this.status = status;
    this.code = code;
    this.permanent =
      status === 501 ||
      status === 503 ||
      code === "TTS_NOT_CONFIGURED" ||
      code === "VOICE_DISABLED";
  }
}

interface InflightEntry {
  promise: Promise<Blob>;
  controller: AbortController;
  isPrefetch: boolean;
}

export interface CloudTtsCacheOptions {
  fetchImpl?: typeof fetch;
  maxClips?: number;
  cooldownMs?: number;
  now?: () => number;
}

/** Normalizes text into a bounded cache key matching the TTS endpoint limit. */
export function normalizeTtsKey(text: string): string {
  return text.slice(0, MAX_TTS_CHARS).trim();
}

function buildClipKey(normText: string, voiceName?: string, model?: string): string {
  const scope = [voiceName ?? "", model ?? ""].join("|");
  return voiceName || model ? `${scope}::${normText}` : normText;
}

/** Bounded LRU audio cache and abortable lookahead prefetcher for Cloud TTS. */
export class CloudTtsCache {
  private readonly fetchImpl: typeof fetch;
  private readonly maxClips: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly clips = new Map<string, Blob>();
  private readonly inflight = new Map<string, InflightEntry>();
  private prefetchBlockedUntil = 0;

  constructor(options: CloudTtsCacheOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.maxClips = Math.max(1, options.maxClips ?? MAX_CACHED_CLIPS);
    this.cooldownMs = Math.max(0, options.cooldownMs ?? PREFETCH_COOLDOWN_MS);
    this.now = options.now ?? (() => Date.now());
  }

  /** Returns a cached audio clip if present and refreshes its LRU recency. */
  public getCached(text: string, voiceName?: string, model?: string): Blob | null {
    const norm = normalizeTtsKey(text);
    if (!norm) return null;
    const key = buildClipKey(norm, voiceName, model);
    const hit = this.clips.get(key);
    if (!hit) return null;
    this.clips.delete(key);
    this.clips.set(key, hit);
    return hit;
  }

  /** True when this audio is cached or already being fetched. */
  public has(text: string, voiceName?: string, model?: string): boolean {
    const norm = normalizeTtsKey(text);
    if (!norm) return false;
    const key = buildClipKey(norm, voiceName, model);
    return this.clips.has(key) || this.inflight.has(key);
  }

  /** Fetches audio for active playback, reusing cache or promoting any in-flight prefetch. */
  public async fetchForeground(text: string, voiceName?: string, model?: string): Promise<Blob> {
    const cached = this.getCached(text, voiceName, model);
    if (cached) return cached;

    const norm = normalizeTtsKey(text);
    if (!norm) {
      throw new Error("Cloud voice unavailable — using browser voice.");
    }

    const key = buildClipKey(norm, voiceName, model);
    const existing = this.inflight.get(key);
    if (existing) {
      existing.isPrefetch = false;
      return existing.promise;
    }

    return this.startFetch(key, norm, false, voiceName, model).promise;
  }

  /** Speculatively prefetches audio into the cache unless already cached, in-flight, or cooled down. */
  public async prefetch(text: string, voiceName?: string, model?: string): Promise<boolean> {
    const norm = normalizeTtsKey(text);
    if (!norm) return false;
    const key = buildClipKey(norm, voiceName, model);
    if (this.clips.has(key) || this.inflight.has(key)) return false;
    if (this.now() < this.prefetchBlockedUntil) return false;

    try {
      await this.startFetch(key, norm, true, voiceName, model).promise;
      return true;
    } catch {
      return false;
    }
  }

  /** Aborts only speculative prefetches while leaving active or promoted foreground fetches intact. */
  public abortPrefetches(): void {
    for (const [key, entry] of this.inflight.entries()) {
      if (!entry.isPrefetch) continue;
      this.inflight.delete(key);
      entry.controller.abort();
    }
  }

  /** Aborts all in-flight TTS requests, including foreground fetches. */
  public abortAll(): void {
    this.abortAllExcept();
  }

  /** Aborts all in-flight TTS requests except optional text keys to keep warm across linear playback. */
  public abortAllExcept(keepTexts: string | string[] = [], voiceName?: string, model?: string): void {
    const keepList = Array.isArray(keepTexts) ? keepTexts : [keepTexts];
    const keepKeys = new Set(
      keepList
        .map((t) => normalizeTtsKey(t))
        .filter(Boolean)
        .map((norm) => buildClipKey(norm, voiceName, model))
    );
    for (const [key, entry] of this.inflight.entries()) {
      if (keepKeys.has(key)) continue;
      this.inflight.delete(key);
      entry.controller.abort();
    }
  }

  /** Aborts all in-flight work, clears cached clips, and resets cooldown state. */
  public clear(): void {
    this.abortAll();
    this.clips.clear();
    this.prefetchBlockedUntil = 0;
  }

  private startFetch(
    key: string,
    normText: string,
    isPrefetch: boolean,
    voiceName?: string,
    model?: string
  ): InflightEntry {
    const controller = new AbortController();
    const entry: InflightEntry = {
      controller,
      isPrefetch,
      promise: Promise.resolve(new Blob()),
    };

    entry.promise = (async (): Promise<Blob> => {
      try {
        const response = await this.fetchImpl("/api/v1/voice/tts", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: normText,
            ...(voiceName ? { voiceName } : {}),
            ...(model ? { model } : {}),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          let message = "Cloud voice unavailable — using browser voice.";
          let code: string | undefined;
          try {
            const payload = (await response.json()) as {
              message?: string;
              code?: string;
              error?: { message?: string };
            };
            code = payload.code;
            const serverMessage = payload.message ?? payload.error?.message;
            if (serverMessage) {
              message = `${serverMessage} Using browser voice.`;
            }
          } catch {
            // Ignore non-JSON error responses.
          }

          const err = new CloudTtsError(message, response.status, code);
          if (err.permanent) {
            this.prefetchBlockedUntil = Number.POSITIVE_INFINITY;
          } else if (response.status === 429 || response.status >= 500) {
            this.prefetchBlockedUntil = this.now() + this.cooldownMs;
          }
          throw err;
        }

        const blob = await response.blob();
        this.setClip(key, blob);
        return blob;
      } catch (err) {
        if (!controller.signal.aborted && isNetworkError(err)) {
          this.prefetchBlockedUntil = this.now() + this.cooldownMs;
        }
        throw err;
      } finally {
        if (this.inflight.get(key) === entry) {
          this.inflight.delete(key);
        }
      }
    })();

    this.inflight.set(key, entry);
    return entry;
  }

  private setClip(key: string, blob: Blob): void {
    if (this.clips.has(key)) {
      this.clips.delete(key);
    } else if (this.clips.size >= this.maxClips) {
      const oldest = this.clips.keys().next().value;
      if (oldest !== undefined) {
        this.clips.delete(oldest);
      }
    }
    this.clips.set(key, blob);
  }
}

function isNetworkError(err: unknown): boolean {
  if (!(err instanceof Error) || err instanceof CloudTtsError) return false;
  return err.name !== "AbortError" && !err.message.includes("browser voice");
}
