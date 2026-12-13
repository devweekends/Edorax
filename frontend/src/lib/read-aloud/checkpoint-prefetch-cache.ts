import { apiFetch } from "@/lib/api-client";
import type { ChapterQuestionAnswer } from "@/lib/chapter-question";
import type {
  ChapterAskDepth,
  ChapterAskStyle,
  ChapterTeachBackPromptResponse,
  PracticeQuizGenerateResponse,
} from "@/shared/api/chapters";

const MAX_PREFETCH_ENTRIES = 10;

interface InflightEntry<T> {
  promise: Promise<T>;
  controller: AbortController;
  isPrefetch: boolean;
}

/** Bounded LRU + abortable in-flight cache with foreground promotion for checkpoint AI calls. */
export class PrefetchStore<T> {
  private readonly maxEntries: number;
  private readonly cache = new Map<string, T>();
  private readonly inflight = new Map<string, InflightEntry<T>>();

  constructor(maxEntries = MAX_PREFETCH_ENTRIES) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  /** Returns true when a key is already cached or currently in flight. */
  public has(key: string): boolean {
    return this.cache.has(key) || this.inflight.has(key);
  }

  /** Returns a cached entry if present, optionally removing it on read. */
  public getCached(key: string, options: { consume: boolean }): T | null {
    if (!this.cache.has(key)) return null;
    const value = this.cache.get(key) as T;
    this.cache.delete(key);
    if (!options.consume) {
      this.cache.set(key, value);
    }
    return value;
  }

  /** Starts a speculative background fetch unless already cached or in-flight. */
  public async prefetch(
    key: string,
    fetcher: (signal: AbortSignal) => Promise<T>
  ): Promise<T | null> {
    if (!key || this.cache.has(key) || this.inflight.has(key)) {
      return null;
    }

    const controller = new AbortController();
    const entry: InflightEntry<T> = {
      controller,
      isPrefetch: true,
      promise: Promise.resolve(undefined as T),
    };

    entry.promise = (async () => {
      try {
        const result = await fetcher(controller.signal);
        this.setCached(key, result);
        return result;
      } finally {
        if (this.inflight.get(key) === entry) {
          this.inflight.delete(key);
        }
      }
    })();

    this.inflight.set(key, entry);
    try {
      return await entry.promise;
    } catch {
      return null;
    }
  }

  /** Returns cached value or promotes an in-flight prefetch so foreground callers reuse it safely. */
  public consumeOrWait(key: string, options: { consume: boolean }): Promise<T> | null {
    const cached = this.getCached(key, options);
    if (cached !== null) {
      return Promise.resolve(cached);
    }

    const existing = this.inflight.get(key);
    if (!existing) return null;

    existing.isPrefetch = false;
    return existing.promise.then((value) => {
      if (options.consume) {
        this.cache.delete(key);
      }
      return value;
    });
  }

  /** Aborts only speculative prefetches while leaving promoted foreground requests running. */
  public abortPrefetches(): void {
    for (const [key, entry] of this.inflight.entries()) {
      if (!entry.isPrefetch) continue;
      this.inflight.delete(key);
      entry.controller.abort();
    }
  }

  /** Aborts all active fetches and clears cached entries. */
  public clear(): void {
    for (const [key, entry] of this.inflight.entries()) {
      this.inflight.delete(key);
      entry.controller.abort();
    }
    this.cache.clear();
  }

  private setCached(key: string, value: T): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, value);
  }
}

export function buildAskPrefetchKey(params: {
  chapterId: string;
  question: string;
  style?: ChapterAskStyle;
  depth?: ChapterAskDepth;
}): string {
  return [
    params.chapterId,
    params.style ?? "direct",
    params.depth ?? "standard",
    params.question.trim(),
  ].join("::");
}

export function buildQuizPrefetchKey(params: {
  chapterId: string;
  focus?: string;
  count: number;
  depth?: ChapterAskDepth;
}): string {
  return [
    params.chapterId,
    String(params.count),
    params.depth ?? "standard",
    (params.focus ?? "").trim(),
  ].join("::");
}

export function buildTeachBackPrefetchKey(params: {
  chapterId: string;
  topic?: string;
  excerpt: string;
  depth?: ChapterAskDepth;
}): string {
  return [
    params.chapterId,
    params.depth ?? "standard",
    (params.topic ?? "").trim(),
    params.excerpt.trim(),
  ].join("::");
}

const askStore = new PrefetchStore<ChapterQuestionAnswer>();
const quizStore = new PrefetchStore<PracticeQuizGenerateResponse>();
const teachBackStore = new PrefetchStore<ChapterTeachBackPromptResponse>();

export const checkpointPrefetch = {
  async prefetchAsk(
    params: {
      chapterId: string;
      question: string;
      style?: ChapterAskStyle;
      depth?: ChapterAskDepth;
    },
    onQuota?: (quota: { remaining: number; dailyLimit: number }) => void
  ): Promise<void> {
    const question = params.question.trim();
    if (!question) return;
    const key = buildAskPrefetchKey({ ...params, question });
    const res = await askStore.prefetch(key, (signal) =>
      apiFetch<ChapterQuestionAnswer>(`/api/v1/chapters/${params.chapterId}/ask`, {
        method: "POST",
        signal,
        json: {
          question,
          stream: false,
          ...(params.style && params.style !== "direct" ? { style: params.style } : {}),
          ...(params.depth && params.depth !== "standard" ? { depth: params.depth } : {}),
        },
      })
    );
    if (res) {
      onQuota?.({ remaining: res.remaining, dailyLimit: res.dailyLimit });
    }
  },

  hasPrefetchedAsk(params: {
    chapterId: string;
    question: string;
    style?: ChapterAskStyle;
    depth?: ChapterAskDepth;
  }): boolean {
    return askStore.has(buildAskPrefetchKey(params));
  },

  consumePrefetchedAsk(params: {
    chapterId: string;
    question: string;
    style?: ChapterAskStyle;
    depth?: ChapterAskDepth;
  }): Promise<ChapterQuestionAnswer> | null {
    return askStore.consumeOrWait(buildAskPrefetchKey(params), { consume: true });
  },

  async prefetchQuiz(
    params: {
      chapterId: string;
      focus?: string;
      count: number;
      depth?: ChapterAskDepth;
    },
    onQuota?: (quota: { remaining: number; dailyLimit: number }) => void
  ): Promise<void> {
    const focusText = (params.focus ?? "").trim();
    const key = buildQuizPrefetchKey({ ...params, focus: focusText });
    const res = await quizStore.prefetch(key, (signal) =>
      apiFetch<PracticeQuizGenerateResponse>(`/api/v1/chapters/${params.chapterId}/practice-quiz`, {
        method: "POST",
        signal,
        json: {
          count: params.count,
          ...(focusText ? { focus: focusText } : {}),
          ...(params.depth && params.depth !== "standard" ? { depth: params.depth } : {}),
        },
      })
    );
    if (res) {
      onQuota?.({ remaining: res.remaining, dailyLimit: res.dailyLimit });
    }
  },

  hasPrefetchedQuiz(params: {
    chapterId: string;
    focus?: string;
    count: number;
    depth?: ChapterAskDepth;
  }): boolean {
    return quizStore.has(buildQuizPrefetchKey({ ...params, focus: (params.focus ?? "").trim() }));
  },

  consumePrefetchedQuiz(params: {
    chapterId: string;
    focus?: string;
    count: number;
    depth?: ChapterAskDepth;
  }): Promise<PracticeQuizGenerateResponse> | null {
    return quizStore.consumeOrWait(buildQuizPrefetchKey(params), { consume: true });
  },

  async prefetchTeachBackPrompt(
    params: {
      chapterId: string;
      topic?: string;
      excerpt: string;
      depth?: ChapterAskDepth;
    },
    onQuota?: (quota: { remaining: number; dailyLimit: number }) => void
  ): Promise<void> {
    const topicText = (params.topic ?? "").trim();
    const key = buildTeachBackPrefetchKey({ ...params, topic: topicText });
    const res = await teachBackStore.prefetch(key, (signal) =>
      apiFetch<ChapterTeachBackPromptResponse>(
        `/api/v1/chapters/${params.chapterId}/teach-back/prompt`,
        {
          method: "POST",
          signal,
          json: {
            ...(topicText ? { topic: topicText } : {}),
            excerpt: params.excerpt,
            ...(params.depth ? { depth: params.depth } : {}),
          },
        }
      )
    );
    if (res) {
      onQuota?.({ remaining: res.remaining, dailyLimit: res.dailyLimit });
    }
  },

  getOrWaitTeachBackPrompt(params: {
    chapterId: string;
    topic?: string;
    excerpt: string;
    depth?: ChapterAskDepth;
  }): Promise<ChapterTeachBackPromptResponse> | null {
    return teachBackStore.consumeOrWait(buildTeachBackPrefetchKey(params), { consume: false });
  },

  abortPrefetches(): void {
    askStore.abortPrefetches();
    quizStore.abortPrefetches();
    teachBackStore.abortPrefetches();
  },
};
