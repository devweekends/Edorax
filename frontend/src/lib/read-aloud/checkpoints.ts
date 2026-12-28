import type { ChapterCheckpointItem, ChapterCheckpointSuggestedAction } from "@/shared/api/chapters";
import type {
  ChapterEndActionMode,
  GuidedActionMode,
  GuidedBoundaryMode,
  GuidedDisplayMode,
} from "./types";

export const CHECKPOINT_WINDOW_SIZE = 80;
export const CHECKPOINT_LOOKAHEAD_TRIGGER = 20;
export const VOICE_SNOOZE_DURATION_MS = 60 * 60 * 1000;

export interface CheckpointWindowRange {
  start: number;
  end: number;
}

export const GUIDED_BOUNDARY_OPTIONS: ReadonlyArray<{ id: GuidedBoundaryMode; label: string }> = [
  { id: "ai", label: "Smart concept checkpoints (AI)" },
  { id: "section", label: "After each section heading" },
  { id: "paragraph", label: "After each paragraph" },
];

export const GUIDED_DISPLAY_OPTIONS: ReadonlyArray<{ id: GuidedDisplayMode; label: string }> = [
  { id: "modal", label: "Centered modal" },
  { id: "sidepanel", label: "Side panel" },
];

export const GUIDED_ACTION_OPTIONS: ReadonlyArray<{ id: GuidedActionMode; label: string }> = [
  { id: "auto", label: "Auto (explain, quiz, or summary)" },
  { id: "explain", label: "Explain the section" },
  { id: "quiz", label: "Quick 1-question quiz" },
  { id: "voice", label: "Voice teach-back (speak your answer)" },
  { id: "summarize", label: "Summarize the section" },
  { id: "pause-only", label: "Pause and wait for my question" },
];

export const CHAPTER_END_ACTION_OPTIONS: ReadonlyArray<{ id: ChapterEndActionMode; label: string }> = [
  { id: "quiz-3", label: "Chapter quiz (3 questions)" },
  { id: "quiz-5", label: "Chapter quiz (5 questions)" },
  { id: "summarize", label: "Summarize the chapter" },
  { id: "voice", label: "Voice teach-back (whole chapter)" },
  { id: "live-call", label: "Live voice call" },
  { id: "pause-only", label: "Pause and wait for my question" },
  { id: "none", label: "Just stop" },
];

/** Resolves the configured chapter-end Guided Mode wrap-up action, honoring voice snooze. */
export function resolveChapterEndAction(
  action: ChapterEndActionMode,
  voiceSnoozedUntil = 0,
  now = Date.now()
): { resolvedAction: Exclude<GuidedActionMode, "auto"> | "live-call"; quizCount?: number } | null {
  switch (action) {
    case "none":
      return null;
    case "quiz-3":
      return { resolvedAction: "quiz", quizCount: 3 };
    case "quiz-5":
      return { resolvedAction: "quiz", quizCount: 5 };
    case "summarize":
      return { resolvedAction: "summarize" };
    case "pause-only":
      return { resolvedAction: "pause-only" };
    case "voice":
    case "live-call":
      if (isVoiceSnoozed(voiceSnoozedUntil, now)) {
        return { resolvedAction: "quiz", quizCount: 3 };
      }
      return { resolvedAction: action };
  }
}

/** Returns true while voice checkpoints are temporarily snoozed. */
export function isVoiceSnoozed(voiceSnoozedUntil: number | undefined, now = Date.now()): boolean {
  return typeof voiceSnoozedUntil === "number" && Number.isFinite(voiceSnoozedUntil) && voiceSnoozedUntil > now;
}

/** Formats remaining voice snooze duration (e.g. "45m left"), or empty when inactive. */
export function formatVoiceSnoozeRemaining(
  voiceSnoozedUntil: number | undefined,
  now = Date.now()
): string {
  if (!isVoiceSnoozed(voiceSnoozedUntil, now)) return "";
  const mins = Math.max(1, Math.ceil(((voiceSnoozedUntil ?? 0) - now) / 60_000));
  return `${mins}m left`;
}

/** Resolves the action to run at a checkpoint when the learner's preference is `auto` or explicit, honoring voice snooze. */
export function resolveGuidedAction(
  preferredAction: GuidedActionMode,
  suggestedAction: unknown,
  voiceSnoozedUntil = 0,
  now = Date.now()
): Exclude<GuidedActionMode, "auto"> {
  let resolved: Exclude<GuidedActionMode, "auto">;
  if (preferredAction !== "auto") {
    resolved = preferredAction;
  } else if (suggestedAction === "quiz" || suggestedAction === "summarize" || suggestedAction === "explain") {
    resolved = suggestedAction;
  } else {
    resolved = "explain";
  }
  if (resolved === "voice" && isVoiceSnoozed(voiceSnoozedUntil, now)) {
    return "quiz";
  }
  return resolved;
}

/** Deterministic check-in heuristic for heading/paragraph boundaries when AI hasn't suggested one. */
export function inferSectionSuggestedAction(
  sentenceCount: number,
  excerpt: string
): ChapterCheckpointSuggestedAction {
  const words = excerpt.trim().split(/\s+/).filter(Boolean).length;
  if (sentenceCount >= 5 || words >= 95) return "summarize";
  if (/\b(because|therefore|ensures|prevents|instead of|vs\.?|tradeoff|always|never)\b/i.test(excerpt)) {
    return "quiz";
  }
  return "explain";
}

/** Picks an 80-sentence planning slice starting at `fromIndex` when at least 4 sentences exist. */
export function selectCheckpointWindow(
  totalSentences: number,
  fromIndex: number,
  windowSize = CHECKPOINT_WINDOW_SIZE
): CheckpointWindowRange | null {
  if (totalSentences < 4) return null;
  const start = Math.max(0, Math.min(Math.floor(fromIndex), totalSentences - 1));
  if (totalSentences - start < 2) return null;
  return {
    start,
    end: Math.min(totalSentences, start + Math.max(2, windowSize)),
  };
}

/** Fewest sentences allowed between two AI stops, so stops never come back to back. */
export const MIN_CHECKPOINT_GAP_SENTENCES = 5;

/**
 * Moves stops that landed on a heading back to the end of the text before it: a heading introduces what
 * comes next, so pausing after it would ask about something not read yet. Stops with no text before are dropped.
 */
export function moveStopsOffHeadings(
  items: readonly ChapterCheckpointItem[],
  headings: ReadonlySet<number>
): ChapterCheckpointItem[] {
  const moved: ChapterCheckpointItem[] = [];
  let nextStart = -1;
  for (const item of items) {
    const startSentenceIndex = nextStart >= 0 ? nextStart : item.startSentenceIndex;
    let stop = item.stopAfterSentenceIndex;
    while (stop >= startSentenceIndex && headings.has(stop)) stop -= 1;
    if (stop < startSentenceIndex) {
      nextStart = startSentenceIndex;
      continue;
    }
    moved.push({ ...item, startSentenceIndex, stopAfterSentenceIndex: stop });
    nextStart = stop + 1;
  }
  return moved;
}

/**
 * Merges checkpoint plans across windows in ascending order without overlapping sentence ranges.
 * A stop closer than `minGap` sentences to the previous one is dropped; the next stop covers its text.
 */
export function mergeCheckpointPlans(
  existing: ChapterCheckpointItem[],
  incoming: ChapterCheckpointItem[],
  minGap: number = MIN_CHECKPOINT_GAP_SENTENCES
): ChapterCheckpointItem[] {
  const byStop = new Map<number, ChapterCheckpointItem>();
  for (const item of existing) {
    byStop.set(item.stopAfterSentenceIndex, item);
  }
  for (const item of incoming) {
    byStop.set(item.stopAfterSentenceIndex, item);
  }

  const sorted = Array.from(byStop.values()).sort(
    (a, b) => a.stopAfterSentenceIndex - b.stopAfterSentenceIndex
  );

  const merged: ChapterCheckpointItem[] = [];
  for (const item of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && item.stopAfterSentenceIndex - prev.stopAfterSentenceIndex < minGap) continue;
    const startSentenceIndex = prev
      ? Math.max(item.startSentenceIndex, prev.stopAfterSentenceIndex + 1)
      : item.startSentenceIndex;
    merged.push({
      ...item,
      startSentenceIndex: Math.min(startSentenceIndex, item.stopAfterSentenceIndex),
    });
  }
  return merged;
}

/** Cooldown after a failed checkpoint-plan request: wait out the server's minute window on a 429. */
export const CHECKPOINT_PLAN_RATE_LIMIT_COOLDOWN_MS = 60_000;
export const CHECKPOINT_PLAN_ERROR_COOLDOWN_MS = 30_000;

export function checkpointPlanCooldownMs(status: number | undefined): number {
  return status === 429 ? CHECKPOINT_PLAN_RATE_LIMIT_COOLDOWN_MS : CHECKPOINT_PLAN_ERROR_COOLDOWN_MS;
}

/**
 * Whether a new checkpoint-plan request may start for a chapter. Only one request runs at a time,
 * because every sentence asks again: overlapping windows would be planned twice and crowd the
 * checkpoints, and after a failure each sentence would retry at once.
 */
export function canStartCheckpointPlan(params: {
  inflightForChapter: number;
  blockedUntil: number | undefined;
  now?: number;
}): boolean {
  if (params.inflightForChapter > 0) return false;
  const now = params.now ?? Date.now();
  return !(typeof params.blockedUntil === "number" && params.blockedUntil > now);
}

/** Returns the next unplanned window start for the active position or approaching lookahead boundary. */
export function getNextUnplannedWindowStart(params: {
  currentIndex: number;
  totalSentences: number;
  plannedRanges: CheckpointWindowRange[];
  lookahead?: number;
}): number | null {
  const { currentIndex, totalSentences, plannedRanges } = params;
  const lookahead = params.lookahead ?? CHECKPOINT_LOOKAHEAD_TRIGGER;
  if (totalSentences < 4) return null;

  const idx = Math.max(0, Math.min(Math.floor(currentIndex), totalSentences - 1));
  const covering = plannedRanges.find((r) => idx >= r.start && idx < r.end);
  if (!covering) {
    return totalSentences - idx >= 2 ? idx : null;
  }

  if (covering.end < totalSentences && covering.end - idx <= lookahead) {
    const nextStart = covering.end;
    const nextCovered = plannedRanges.some((r) => nextStart >= r.start && nextStart < r.end);
    if (!nextCovered && totalSentences - nextStart >= 2) {
      return nextStart;
    }
  }

  return null;
}
