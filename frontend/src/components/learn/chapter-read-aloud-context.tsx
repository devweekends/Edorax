"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useAskChapterOptional } from "@/components/learn/ask-chapter-context";
import { ApiError, apiFetch } from "@/lib/api-client";
import {
  CHAPTER_END_ACTION_OPTIONS,
  VOICE_SNOOZE_DURATION_MS,
  canStartCheckpointPlan,
  checkpointPlanCooldownMs,
  getNextUnplannedWindowStart,
  mergeCheckpointPlans,
  moveStopsOffHeadings,
  selectCheckpointWindow,
  type CheckpointWindowRange,
} from "@/lib/read-aloud/checkpoints";
import { checkpointPrefetch } from "@/lib/read-aloud/checkpoint-prefetch-cache";
import { ChapterSpeechController, scrollArticleToHeading } from "@/lib/read-aloud/controller";
import {
  buildChapterEndSummaryPrompt,
  buildCheckpointExplainPrompt,
  buildCheckpointSummaryPrompt,
  buildTeachBackExcerpt,
} from "@/lib/read-aloud/prompts";
import { buildActivityPauseSpeech } from "@/lib/read-aloud/teacher-voice-script";
import {
  DEFAULT_READ_ALOUD_SETTINGS,
  DEFAULT_READ_ALOUD_SETTINGS_JSON,
  INITIAL_READ_ALOUD_STATE,
  READ_ALOUD_SETTINGS_STORAGE_KEY,
  type GuidedCheckpointInfo,
  type ReadAloudSettings,
  type ReadAloudState,
} from "@/lib/read-aloud/types";
import { useBrowserStorage } from "@/lib/use-browser-storage";
import { getVoiceStatus } from "@/lib/voice-client";
import type { ChapterCheckpointItem, ChapterCheckpointsResponse } from "@/shared/api/chapters";
import { VOICE_TTS_MODELS, VOICE_TTS_VOICES } from "@/shared/voice/schema";

const STORAGE_KEY = READ_ALOUD_SETTINGS_STORAGE_KEY;
const DEFAULT_SETTINGS_JSON = DEFAULT_READ_ALOUD_SETTINGS_JSON;
const EMPTY_VOICES: SpeechSynthesisVoice[] = [];
let cachedVoices: SpeechSynthesisVoice[] = EMPTY_VOICES;

const MAX_PLAN_CACHE_ENTRIES = 15;

interface ChapterPlanCacheEntry {
  items: ChapterCheckpointItem[];
  plannedRanges: CheckpointWindowRange[];
}

const aiCheckpointsCache = new Map<string, ChapterPlanCacheEntry>();
const aiCheckpointsInflight = new Map<string, Promise<ChapterCheckpointItem[]>>();
/** Per chapter+depth: no new plan request before this time (set after a failed request). */
const aiCheckpointsBlockedUntil = new Map<string, number>();

let cachedCloudTtsAvailable: boolean | null = null;
let cloudTtsCheckInflight: Promise<boolean> | null = null;

function probeCloudTtsAvailability(): Promise<boolean> {
  if (cachedCloudTtsAvailable !== null) return Promise.resolve(cachedCloudTtsAvailable);
  if (!cloudTtsCheckInflight) {
    cloudTtsCheckInflight = getVoiceStatus()
      .then((res) => {
        cachedCloudTtsAvailable = Boolean(res.ttsAvailable);
        return cachedCloudTtsAvailable;
      })
      .catch(() => {
        cachedCloudTtsAvailable = false;
        return false;
      })
      .finally(() => {
        cloudTtsCheckInflight = null;
      });
  }
  return cloudTtsCheckInflight;
}

function getPlanCacheEntry(key: string): ChapterPlanCacheEntry | undefined {
  const hit = aiCheckpointsCache.get(key);
  if (!hit) return undefined;
  aiCheckpointsCache.delete(key);
  aiCheckpointsCache.set(key, hit);
  return hit;
}

function setPlanCacheEntry(key: string, entry: ChapterPlanCacheEntry): void {
  if (aiCheckpointsCache.has(key)) {
    aiCheckpointsCache.delete(key);
  } else if (aiCheckpointsCache.size >= MAX_PLAN_CACHE_ENTRIES) {
    const oldest = aiCheckpointsCache.keys().next().value;
    if (oldest !== undefined) aiCheckpointsCache.delete(oldest);
  }
  aiCheckpointsCache.set(key, entry);
}

const VALID_CHAPTER_END_ACTIONS = new Set(CHAPTER_END_ACTION_OPTIONS.map((opt) => opt.id));
const VALID_CLOUD_VOICES = new Set<string>(VOICE_TTS_VOICES);
const VALID_CLOUD_TTS_MODELS = new Set<string>(VOICE_TTS_MODELS);

function parseSettings(raw: string): ReadAloudSettings {
  try {
    const parsed = JSON.parse(raw) as Partial<ReadAloudSettings>;
    const legacySkip = parsed.skipCodeBlocks === true;
    const codeBlockMode =
      parsed.codeBlockMode === "pause" ||
      parsed.codeBlockMode === "skip" ||
      parsed.codeBlockMode === "read"
        ? parsed.codeBlockMode
        : legacySkip
          ? "skip"
          : DEFAULT_READ_ALOUD_SETTINGS.codeBlockMode;
    const chapterEndAction =
      typeof parsed.chapterEndAction === "string" &&
      VALID_CHAPTER_END_ACTIONS.has(parsed.chapterEndAction as ReadAloudSettings["chapterEndAction"])
        ? (parsed.chapterEndAction as ReadAloudSettings["chapterEndAction"])
        : DEFAULT_READ_ALOUD_SETTINGS.chapterEndAction;
    const cloudVoiceName =
      typeof parsed.cloudVoiceName === "string" && VALID_CLOUD_VOICES.has(parsed.cloudVoiceName)
        ? (parsed.cloudVoiceName as ReadAloudSettings["cloudVoiceName"])
        : DEFAULT_READ_ALOUD_SETTINGS.cloudVoiceName;
    const cloudTtsModel =
      typeof parsed.cloudTtsModel === "string" && VALID_CLOUD_TTS_MODELS.has(parsed.cloudTtsModel)
        ? (parsed.cloudTtsModel as ReadAloudSettings["cloudTtsModel"])
        : DEFAULT_READ_ALOUD_SETTINGS.cloudTtsModel;
    return {
      ...DEFAULT_READ_ALOUD_SETTINGS,
      ...parsed,
      codeBlockMode,
      skipCodeBlocks: codeBlockMode === "skip",
      pauseOnDiagrams:
        typeof parsed.pauseOnDiagrams === "boolean"
          ? parsed.pauseOnDiagrams
          : DEFAULT_READ_ALOUD_SETTINGS.pauseOnDiagrams,
      pauseOnExercises:
        typeof parsed.pauseOnExercises === "boolean"
          ? parsed.pauseOnExercises
          : DEFAULT_READ_ALOUD_SETTINGS.pauseOnExercises,
      readInlineQuizChoices:
        typeof parsed.readInlineQuizChoices === "boolean"
          ? parsed.readInlineQuizChoices
          : DEFAULT_READ_ALOUD_SETTINGS.readInlineQuizChoices,
      readGoDeeper:
        typeof parsed.readGoDeeper === "boolean"
          ? parsed.readGoDeeper
          : DEFAULT_READ_ALOUD_SETTINGS.readGoDeeper,
      chapterEndAction,
      cloudVoiceName,
      cloudTtsModel,
      rate:
        typeof parsed.rate === "number" && Number.isFinite(parsed.rate)
          ? Math.max(0.6, Math.min(2.2, parsed.rate))
          : DEFAULT_READ_ALOUD_SETTINGS.rate,
      voiceSnoozedUntil:
        typeof parsed.voiceSnoozedUntil === "number" &&
        Number.isFinite(parsed.voiceSnoozedUntil) &&
        parsed.voiceSnoozedUntil >= 0
          ? parsed.voiceSnoozedUntil
          : 0,
    };
  } catch {
    return DEFAULT_READ_ALOUD_SETTINGS;
  }
}

function subscribeVoices(callback: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return () => {};
  }
  const onVoicesChanged = () => {
    cachedVoices = [...window.speechSynthesis.getVoices()];
    callback();
  };
  window.speechSynthesis.addEventListener("voiceschanged", onVoicesChanged);
  return () => window.speechSynthesis.removeEventListener("voiceschanged", onVoicesChanged);
}

function getVoicesSnapshot(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return EMPTY_VOICES;
  }
  const list = window.speechSynthesis.getVoices();
  if (list.length !== cachedVoices.length) {
    cachedVoices = [...list];
  }
  return cachedVoices;
}

export type SaveHighlight = (range: Range, options: { note: boolean }) => void;

export interface ChapterReadAloudContextValue {
  enabled: boolean;
  cloudVoiceAvailable: boolean | null;
  barOpen: boolean;
  setBarOpen: (open: boolean) => void;
  /** Bumped each time the learner asks for settings before playing; the player opens its panel. */
  settingsRequest: number;
  /** Opens the player with its settings panel, without starting to read. */
  openSettings: () => void;
  state: ReadAloudState;
  settings: ReadAloudSettings;
  updateSettings: (patch: Partial<ReadAloudSettings>) => void;
  voices: SpeechSynthesisVoice[];
  tutorPausedAt: number | null;
  speakingSnippetId: string | null;
  play: (startIndex?: number) => void;
  snoozeVoiceCheckpoints: () => void;
  playRange: (range: Range) => void;
  speakSnippet: (text: string, snippetId?: string) => void;
  stopSnippet: (prefix?: string) => void;
  pause: () => void;
  pauseForTutor: () => void;
  resume: () => void;
  speakFeedbackAndContinue: () => void;
  dismissCheckpoint: () => void;
  dismissFinishedChapter: () => void;
  subscribeCheckpoint: (listener: (checkpoint: GuidedCheckpointInfo) => void) => () => void;
  stop: () => void;
  next: () => void;
  prev: () => void;
  jumpTo: (index: number) => void;
  jumpToHeading: (headingText: string) => boolean;
  /** Saves the sentence being read as a highlight. With `note`, pauses and opens its note. */
  highlightActiveSentence: (options?: { note?: boolean }) => void;
  /** The chapter's highlight layer registers how to save a passage. Returns the cleanup. */
  registerHighlighter: (save: SaveHighlight) => () => void;
  clearError: () => void;
}

const ChapterReadAloudContext = createContext<ChapterReadAloudContextValue | null>(null);

export function ChapterReadAloudProvider({
  articleRef,
  scrollRef,
  chapterId,
  enabled = true,
  children,
}: {
  articleRef: RefObject<HTMLElement | null>;
  scrollRef: RefObject<HTMLElement | null>;
  chapterId: string;
  enabled?: boolean;
  children: ReactNode;
}) {
  const askCtx = useAskChapterOptional();
  const askRef = useRef(askCtx);
  useEffect(() => {
    askRef.current = askCtx;
  }, [askCtx]);

  const [settingsRaw, setSettingsRaw] = useBrowserStorage(STORAGE_KEY, DEFAULT_SETTINGS_JSON);
  const settings = useMemo(() => parseSettings(settingsRaw), [settingsRaw]);
  const [cloudVoiceAvailable, setCloudVoiceAvailable] = useState<boolean | null>(
    () => cachedCloudTtsAvailable
  );
  const [state, setState] = useState<ReadAloudState>(INITIAL_READ_ALOUD_STATE);
  const [barOpen, setBarOpen] = useState(false);
  const [settingsRequest, setSettingsRequest] = useState(0);
  const openSettings = useCallback(() => {
    setBarOpen(true);
    setSettingsRequest((n) => n + 1);
  }, []);
  const [tutorPausedAt, setTutorPausedAt] = useState<number | null>(null);
  const [activeSnippetId, setActiveSnippetId] = useState<string | null>(null);
  const voices = useSyncExternalStore(subscribeVoices, getVoicesSnapshot, () => EMPTY_VOICES);

  const controllerRef = useRef<ChapterSpeechController | null>(null);
  const activeSnippetIdRef = useRef<string | null>(null);
  const settingsRef = useRef(settings);
  const cloudVoiceAvailableRef = useRef(cloudVoiceAvailable);
  const stateRef = useRef(state);
  const checkpointListenersRef = useRef(new Set<(checkpoint: GuidedCheckpointInfo) => void>());
  const lastEmittedCheckpointIdRef = useRef<string>("");
  const lastSpokenActivityKeyRef = useRef<string>("");
  const activityPauseCountRef = useRef(0);
  const lastLookaheadSentenceRef = useRef<number>(-1);
  const ensureAiCheckpointsRef = useRef<(targetIndex?: number) => void>(() => {});

  const ensureAiCheckpoints = useCallback(
    (targetIndex?: number) => {
      const ctrl = controllerRef.current;
      const ask = askRef.current?.ask;
      const activeSettings = settingsRef.current;
      if (!ctrl || !activeSettings.guidedMode || activeSettings.guidedBoundary !== "ai") return;
      if (!ask?.available || (ask.status?.remaining ?? 0) <= 0) return;

      const sentences = ctrl.getSentencesSummary();
      if (sentences.length < 4) return;

      const depth = ask.depth;
      const cacheKey = `${chapterId}:${depth}`;
      const existingEntry = getPlanCacheEntry(cacheKey);
      if (existingEntry && existingEntry.items.length > 0) {
        ctrl.setAiCheckpoints(existingEntry.items, "ready");
      }

      const idx =
        typeof targetIndex === "number" && targetIndex >= 0
          ? targetIndex
          : Math.max(0, stateRef.current.sentenceIndex);

      const nextStart = getNextUnplannedWindowStart({
        currentIndex: idx,
        totalSentences: sentences.length,
        plannedRanges: existingEntry?.plannedRanges ?? [],
      });
      if (nextStart === null) return;

      const win = selectCheckpointWindow(sentences.length, nextStart);
      if (!win) return;

      const windowSentences = sentences.slice(win.start, win.end);
      if (windowSentences.length < 2) return;

      const headings = ctrl.getHeadingIndexes();
      const windowKey = `${chapterId}:${depth}:${win.start}:${win.end}`;
      const existingInflight = aiCheckpointsInflight.get(windowKey);
      if (existingInflight) {
        if (!existingEntry || existingEntry.items.length === 0) {
          ctrl.setAiCheckpoints([], "planning");
        }
        void existingInflight
          .then((items) => {
            const latest = getPlanCacheEntry(cacheKey);
            if (controllerRef.current === ctrl) {
              ctrl.setAiCheckpoints(latest?.items ?? items, "ready");
            }
          })
          .catch(() => {
            const latest = getPlanCacheEntry(cacheKey);
            if (controllerRef.current === ctrl && (!latest || latest.items.length === 0)) {
              ctrl.setAiCheckpoints([], "error");
            }
          });
        return;
      }

      const chapterKeyPrefix = `${cacheKey}:`;
      const inflightForChapter = [...aiCheckpointsInflight.keys()].filter((key) =>
        key.startsWith(chapterKeyPrefix)
      ).length;
      if (
        !canStartCheckpointPlan({
          inflightForChapter,
          blockedUntil: aiCheckpointsBlockedUntil.get(cacheKey),
        })
      ) {
        return;
      }

      if (!existingEntry || existingEntry.items.length === 0) {
        ctrl.setAiCheckpoints([], "planning");
      }

      const task = apiFetch<ChapterCheckpointsResponse>(`/api/v1/chapters/${chapterId}/checkpoints`, {
        method: "POST",
        json: {
          sentences: windowSentences,
          depth,
          preferredAction: activeSettings.guidedAction,
        },
      })
        .then((res) => {
          const current = getPlanCacheEntry(cacheKey) ?? { items: [], plannedRanges: [] };
          const merged = mergeCheckpointPlans(
            current.items,
            moveStopsOffHeadings(res.checkpoints, headings)
          );
          const hasRange = current.plannedRanges.some(
            (r) => r.start === win.start && r.end === win.end
          );
          const plannedRanges = hasRange
            ? current.plannedRanges
            : [...current.plannedRanges, win];
          setPlanCacheEntry(cacheKey, { items: merged, plannedRanges });
          askRef.current?.ask.setStatus((curr) =>
            curr ? { ...curr, remaining: res.remaining, dailyLimit: res.dailyLimit } : curr
          );
          return merged;
        })
        .catch((err: unknown) => {
          const status = err instanceof ApiError ? err.status : undefined;
          aiCheckpointsBlockedUntil.set(cacheKey, Date.now() + checkpointPlanCooldownMs(status));
          throw err;
        })
        .finally(() => {
          aiCheckpointsInflight.delete(windowKey);
        });

      aiCheckpointsInflight.set(windowKey, task);
      void task
        .then((items) => {
          if (controllerRef.current === ctrl) ctrl.setAiCheckpoints(items, "ready");
        })
        .catch(() => {
          const latest = getPlanCacheEntry(cacheKey);
          if (controllerRef.current === ctrl && (!latest || latest.items.length === 0)) {
            ctrl.setAiCheckpoints([], "error");
          }
        });
    },
    [chapterId]
  );

  useEffect(() => {
    ensureAiCheckpointsRef.current = ensureAiCheckpoints;
  }, [ensureAiCheckpoints]);

  useEffect(() => {
    settingsRef.current = settings;
    controllerRef.current?.updateSettings(settings);
  }, [settings]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    cloudVoiceAvailableRef.current = cloudVoiceAvailable;
    controllerRef.current?.setCloudAvailable(cloudVoiceAvailable !== false);
  }, [cloudVoiceAvailable]);

  useEffect(() => {
    if (!enabled || cloudVoiceAvailable !== null) return;
    let active = true;
    void probeCloudTtsAvailability().then((available) => {
      if (active) setCloudVoiceAvailable(available);
    });
    return () => {
      active = false;
    };
  }, [enabled, cloudVoiceAvailable]);

  useEffect(() => {
    if (!enabled) return;
    lastLookaheadSentenceRef.current = -1;
    const ctrl = new ChapterSpeechController(settingsRef.current, (nextState) => {
      setState(nextState);
      if (!nextState.speakingSnippet && activeSnippetIdRef.current !== null) {
        activeSnippetIdRef.current = null;
        setActiveSnippetId(null);
      }
      if (nextState.status === "idle") {
        lastLookaheadSentenceRef.current = -1;
        checkpointPrefetch.abortPrefetches();
      } else if (
        nextState.status === "playing" &&
        !nextState.readingSelection &&
        nextState.sentenceIndex !== lastLookaheadSentenceRef.current
      ) {
        lastLookaheadSentenceRef.current = nextState.sentenceIndex;
        ensureAiCheckpointsRef.current(nextState.sentenceIndex);
        if (nextState.sentenceIndex >= 1 && nextState.totalSentences >= 3) {
          askRef.current?.personalization.saveBookmark({
            chapterId,
            sentenceIndex: nextState.sentenceIndex,
            totalSentences: nextState.totalSentences,
          });
        }
        const imminent = ctrl.getImminentCheckpoint(nextState.sentenceIndex);
        const ask = askRef.current?.ask;
        if (
          imminent &&
          imminent.resolvedAction !== "pause-only" &&
          imminent.resolvedAction !== "live-call" &&
          ask?.available &&
          (ask.status?.remaining ?? 0) > 0
        ) {
          const onQuota = (quota: { remaining: number; dailyLimit: number }) =>
            ask.setStatus((curr) => (curr ? { ...curr, ...quota } : curr));
          switch (imminent.resolvedAction) {
            case "quiz":
              void checkpointPrefetch.prefetchQuiz(
                {
                  chapterId,
                  focus: imminent.kind === "chapter-end" ? "" : imminent.heading,
                  count: imminent.quizCount ?? 1,
                  depth: ask.depth,
                },
                onQuota
              );
              break;
            case "voice":
              void checkpointPrefetch.prefetchTeachBackPrompt(
                {
                  chapterId,
                  topic: imminent.heading,
                  excerpt: buildTeachBackExcerpt(imminent.heading, imminent.excerpt),
                  depth: ask.depth,
                },
                onQuota
              );
              break;
            case "explain":
              void checkpointPrefetch.prefetchAsk(
                {
                  chapterId,
                  question: buildCheckpointExplainPrompt(imminent.heading, imminent.excerpt),
                  style: ask.style,
                  depth: ask.depth,
                },
                onQuota
              );
              break;
            case "summarize":
              void checkpointPrefetch.prefetchAsk(
                {
                  chapterId,
                  question:
                    imminent.kind === "chapter-end"
                      ? buildChapterEndSummaryPrompt(imminent.hasChapterRecap)
                      : buildCheckpointSummaryPrompt(imminent.heading, imminent.excerpt),
                  style: ask.style,
                  depth: ask.depth,
                },
                onQuota
              );
              break;
          }
        }
      }
      if (nextState.pausedForActivity) {
        if (nextState.pausedForActivity.feedback && activeSnippetIdRef.current === "activity-pause") {
          activeSnippetIdRef.current = null;
          setActiveSnippetId(null);
          ctrl.stopSnippet();
        }
        const actKey =
          nextState.pausedForActivity.id ||
          `${nextState.pausedForActivity.label}::${nextState.pausedForActivity.promptText}`;
        if (actKey !== lastSpokenActivityKeyRef.current) {
          lastSpokenActivityKeyRef.current = actKey;
          if (settingsRef.current.autoSpeakAnswers && !nextState.pausedForActivity.feedback) {
            const variantIndex = activityPauseCountRef.current++;
            activeSnippetIdRef.current = "activity-pause";
            setActiveSnippetId("activity-pause");
            ctrl.speakSnippet(
              buildActivityPauseSpeech(
                nextState.pausedForActivity.label,
                nextState.pausedForActivity.kind,
                nextState.pausedForActivity.promptText,
                variantIndex
              )
            );
          }
        }
      } else {
        if (activeSnippetIdRef.current === "activity-pause") {
          activeSnippetIdRef.current = null;
          setActiveSnippetId(null);
          ctrl.stopSnippet();
        }
        lastSpokenActivityKeyRef.current = "";
      }
      const cp = nextState.pausedForCheckpoint;
      if (cp && cp.id !== lastEmittedCheckpointIdRef.current) {
        lastEmittedCheckpointIdRef.current = cp.id;
        for (const listener of checkpointListenersRef.current) {
          listener(cp);
        }
      } else if (!cp) {
        lastEmittedCheckpointIdRef.current = "";
      }
    });
    controllerRef.current = ctrl;
    ctrl.setCloudAvailable(cloudVoiceAvailableRef.current !== false);
    ctrl.attach(articleRef.current, scrollRef.current);

    const depth = askRef.current?.ask.depth ?? "standard";
    const cached = getPlanCacheEntry(`${chapterId}:${depth}`);
    if (cached && cached.items.length > 0) {
      ctrl.setAiCheckpoints(cached.items, "ready");
    }

    return () => {
      checkpointPrefetch.abortPrefetches();
      ctrl.destroy();
      if (controllerRef.current === ctrl) controllerRef.current = null;
    };
  }, [enabled, chapterId, articleRef, scrollRef]);

  useEffect(() => {
    const el = articleRef.current;
    if (!el) return;
    el.dataset.edoraxClickToRead = enabled && settings.clickToRead ? "true" : "false";
  }, [articleRef, enabled, settings.clickToRead]);

  // Re-scan if the article content gains/loses marks or lazily hydrates while idle. While reading, keep the
  // sentence list and only find the text again, so a new highlight never loses the reading position.
  useEffect(() => {
    const el = articleRef.current;
    if (!enabled || !el || typeof MutationObserver === "undefined") return;
    let timer: number | null = null;
    const observer = new MutationObserver(() => {
      if (stateRef.current.status !== "idle") {
        controllerRef.current?.syncAfterDomChange();
        return;
      }
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // Reading may have started since: a re-scan would swap out the sentences being read.
        if (stateRef.current.status === "idle") controllerRef.current?.scan();
      }, 250);
    });
    observer.observe(el, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [articleRef, enabled, chapterId]);

  const updateSettings = useCallback(
    (patch: Partial<ReadAloudSettings>) => {
      const next = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      controllerRef.current?.updateSettings(next);
      setSettingsRaw(JSON.stringify(next));
      if (patch.autoSpeakAnswers === false && activeSnippetIdRef.current) {
        activeSnippetIdRef.current = null;
        setActiveSnippetId(null);
        controllerRef.current?.stopSnippet();
      }
      if (
        (patch.guidedMode === true || patch.guidedBoundary === "ai") &&
        next.guidedMode &&
        next.guidedBoundary === "ai"
      ) {
        ensureAiCheckpoints();
      }
    },
    [ensureAiCheckpoints, setSettingsRaw]
  );

  const play = useCallback(
    (startIndex?: number) => {
      setTutorPausedAt(null);
      setActiveSnippetId(null);
      setBarOpen(true);
      ensureAiCheckpoints(startIndex);
      controllerRef.current?.play(startIndex);
    },
    [ensureAiCheckpoints]
  );

  const playRange = useCallback((range: Range) => {
    setTutorPausedAt(null);
    setActiveSnippetId(null);
    setBarOpen(true);
    controllerRef.current?.playRange(range);
  }, []);

  const speakSnippet = useCallback((text: string, snippetId?: string) => {
    const id = snippetId ?? "__default__";
    activeSnippetIdRef.current = id;
    setActiveSnippetId(id);
    controllerRef.current?.speakSnippet(text);
  }, []);

  const stopSnippet = useCallback((prefix?: string) => {
    if (prefix && !activeSnippetIdRef.current?.startsWith(prefix)) return;
    activeSnippetIdRef.current = null;
    setActiveSnippetId(null);
    controllerRef.current?.stopSnippet();
  }, []);

  const pause = useCallback(() => {
    setTutorPausedAt(null);
    controllerRef.current?.pause();
  }, []);

  const pauseForTutor = useCallback(() => {
    if (stateRef.current.status !== "playing") return;
    const idx = stateRef.current.sentenceIndex >= 0 ? stateRef.current.sentenceIndex : 0;
    setTutorPausedAt(idx);
    controllerRef.current?.pause();
  }, []);

  const resume = useCallback(() => {
    setTutorPausedAt(null);
    setActiveSnippetId(null);
    ensureAiCheckpoints();
    controllerRef.current?.resume();
  }, [ensureAiCheckpoints]);

  const speakFeedbackAndContinue = useCallback(() => {
    setTutorPausedAt(null);
    setActiveSnippetId(null);
    controllerRef.current?.speakFeedbackAndContinue();
  }, []);

  const dismissCheckpoint = useCallback(() => {
    controllerRef.current?.dismissCheckpoint();
  }, []);

  const dismissFinishedChapter = useCallback(() => {
    controllerRef.current?.dismissFinishedChapter();
  }, []);

  const subscribeCheckpoint = useCallback((listener: (checkpoint: GuidedCheckpointInfo) => void) => {
    checkpointListenersRef.current.add(listener);
    return () => {
      checkpointListenersRef.current.delete(listener);
    };
  }, []);

  const stop = useCallback(() => {
    setTutorPausedAt(null);
    setActiveSnippetId(null);
    controllerRef.current?.stop();
  }, []);

  const next = useCallback(() => {
    setTutorPausedAt(null);
    setActiveSnippetId(null);
    controllerRef.current?.next();
  }, []);

  const prev = useCallback(() => {
    setTutorPausedAt(null);
    setActiveSnippetId(null);
    controllerRef.current?.prev();
  }, []);

  const jumpTo = useCallback(
    (index: number) => {
      setTutorPausedAt(null);
      setActiveSnippetId(null);
      setBarOpen(true);
      ensureAiCheckpoints(index);
      controllerRef.current?.jumpTo(index);
    },
    [ensureAiCheckpoints]
  );

  const jumpToHeading = useCallback(
    (headingText: string) => {
      if (controllerRef.current) {
        return controllerRef.current.scrollToHeading(headingText);
      }
      return scrollArticleToHeading(articleRef.current, headingText);
    },
    [articleRef]
  );

  const saveHighlightRef = useRef<SaveHighlight | null>(null);
  const registerHighlighter = useCallback((save: SaveHighlight) => {
    saveHighlightRef.current = save;
    return () => {
      if (saveHighlightRef.current === save) saveHighlightRef.current = null;
    };
  }, []);

  const highlightActiveSentence = useCallback(
    ({ note = false }: { note?: boolean } = {}) => {
      const range = controllerRef.current?.getActiveSentenceRange();
      if (!range) return;
      // Writing a note while the voice moves on would lose the learner's place.
      if (note) pause();
      saveHighlightRef.current?.(range, { note });
    },
    [pause]
  );

  const clearError = useCallback(() => {
    controllerRef.current?.clearError();
  }, []);

  const snoozeVoiceCheckpoints = useCallback(() => {
    updateSettings({ voiceSnoozedUntil: Date.now() + VOICE_SNOOZE_DURATION_MS });
  }, [updateSettings]);

  // Keyboard shortcut: Alt+Shift+P toggles Play/Pause.
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey || event.code !== "KeyP") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
      ) {
        return;
      }
      event.preventDefault();
      if (stateRef.current.status === "playing") {
        controllerRef.current?.pause();
      } else {
        setBarOpen(true);
        ensureAiCheckpoints();
        controllerRef.current?.play();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, ensureAiCheckpoints]);

  // Alt+Click or Click-to-Read mode jumps directly to the clicked sentence inside the article.
  useEffect(() => {
    const el = articleRef.current;
    if (!enabled || !el) return;

    const onClick = (event: MouseEvent) => {
      const clickActive = settingsRef.current.clickToRead || event.altKey;
      if (!clickActive || event.button !== 0) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;

      const target = event.target as HTMLElement | null;
      if (
        !target ||
        target.closest(
          'a, button, input, textarea, select, label, [role="button"], [role="radiogroup"], [contenteditable=""], [contenteditable="true"], .xterm, .react-flow'
        )
      ) {
        return;
      }

      const idx = controllerRef.current?.findSentenceAt(event.clientX, event.clientY) ?? -1;
      if (idx >= 0) {
        event.preventDefault();
        setBarOpen(true);
        ensureAiCheckpoints(idx);
        controllerRef.current?.jumpTo(idx);
      }
    };

    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, [articleRef, enabled, chapterId, ensureAiCheckpoints]);

  const value = useMemo<ChapterReadAloudContextValue>(
    () => ({
      enabled,
      cloudVoiceAvailable,
      barOpen,
      setBarOpen,
      settingsRequest,
      openSettings,
      state,
      settings,
      updateSettings,
      voices,
      tutorPausedAt: state.status === "paused" ? tutorPausedAt : null,
      speakingSnippetId: state.speakingSnippet ? activeSnippetId : null,
      play,
      snoozeVoiceCheckpoints,
      playRange,
      speakSnippet,
      stopSnippet,
      pause,
      pauseForTutor,
      resume,
      speakFeedbackAndContinue,
      dismissCheckpoint,
      dismissFinishedChapter,
      subscribeCheckpoint,
      stop,
      next,
      prev,
      jumpTo,
      jumpToHeading,
      highlightActiveSentence,
      registerHighlighter,
      clearError,
    }),
    [
      enabled,
      cloudVoiceAvailable,
      barOpen,
      settingsRequest,
      openSettings,
      state,
      settings,
      updateSettings,
      voices,
      tutorPausedAt,
      activeSnippetId,
      play,
      snoozeVoiceCheckpoints,
      playRange,
      speakSnippet,
      stopSnippet,
      pause,
      pauseForTutor,
      resume,
      speakFeedbackAndContinue,
      dismissCheckpoint,
      dismissFinishedChapter,
      subscribeCheckpoint,
      stop,
      next,
      prev,
      jumpTo,
      jumpToHeading,
      highlightActiveSentence,
      registerHighlighter,
      clearError,
    ]
  );

  return (
    <ChapterReadAloudContext.Provider value={value}>
      {children}
    </ChapterReadAloudContext.Provider>
  );
}

export function useChapterReadAloud(): ChapterReadAloudContextValue {
  const value = useContext(ChapterReadAloudContext);
  if (!value) throw new Error("useChapterReadAloud must be used inside ChapterReadAloudProvider.");
  return value;
}

export function useChapterReadAloudOptional(): ChapterReadAloudContextValue | null {
  return useContext(ChapterReadAloudContext);
}
