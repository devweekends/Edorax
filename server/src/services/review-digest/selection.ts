import { localDayKey, safeTimeZone } from "../../shared/lib/local-date.js";
import type { ReviewDigestFrequency } from "../../shared/api/review-digest.js";
import type {
  CadenceDecision,
  CadenceEvaluationInput,
  DigestCandidate,
  ItemStateSnapshot,
  SelectDigestOptions,
} from "./types.js";

export const MIN_ELIGIBLE_ITEMS = 3;
export const MIN_TEXT_LENGTH = 20;
export const MAX_PER_CHAPTER = 2;
export const HARD_COOLDOWN_DAYS = 14;
export const REMIND_SOONER_DAYS = 3;
export const MAX_CODE_LINES = 15;
export const INACTIVITY_STEP_DOWN_DAYS = 30;
export const INACTIVITY_PAUSE_DAYS = 60;
export const SPACED_INTERVAL_DAYS = [1, 3, 7, 14, 30, 60, 90] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const FRESH_CUTOFF_DAYS = 14;
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const KIND_WEIGHT: Record<DigestCandidate["kind"], number> = {
  highlight: 5,
  learning_log: 20,
  heading_note: 12,
  open_question: 10,
  code: 0,
};

/** Expanding Leitner-style interval in days for the next review after `reviewCount` prior sends. */
export function nextIntervalDays(reviewCount: number): number {
  const index = Math.max(0, Math.min(SPACED_INTERVAL_DAYS.length - 1, reviewCount));
  return SPACED_INTERVAL_DAYS[index]!;
}

/** Learner's local calendar day ("YYYY-MM-DD"), 24h hour (0..23), and weekday (0 = Sun .. 6 = Sat). */
export function localClockParts(now: Date, timeZone: string | null | undefined): {
  dayKey: string;
  hour: number;
  weekday: number;
} {
  const zone = safeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    hour: "2-digit",
    weekday: "short",
  }).formatToParts(now);
  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  const weekdayStr = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  const rawHour = Number(hourStr);
  return {
    dayKey: localDayKey(now, zone),
    hour: Number.isFinite(rawHour) ? rawHour % 24 : 0,
    weekday: WEEKDAY_INDEX[weekdayStr] ?? now.getUTCDay(),
  };
}

function isScheduledWeekday(frequency: ReviewDigestFrequency, weekday: number): boolean {
  if (frequency === "DAILY") return true;
  if (frequency === "THREE_PER_WEEK") return weekday === 1 || weekday === 3 || weekday === 5;
  if (frequency === "WEEKLY") return weekday === 0;
  return false;
}

/**
 * Decides whether a digest should send during the current hourly slot, enforcing inactivity
 * protection, anti-stacking, local send hour, schedule, and same-day idempotency.
 */
export function evaluateCadence(input: CadenceEvaluationInput): CadenceDecision {
  if (input.frequency === "OFF") return { send: false, reason: "off" };
  if (input.pausedAt) return { send: false, reason: "paused" };

  let effectiveFrequency: ReviewDigestFrequency = input.frequency;
  if (input.lastActiveAt) {
    const inactiveDays = (input.now.getTime() - input.lastActiveAt.getTime()) / DAY_MS;
    if (inactiveDays >= INACTIVITY_PAUSE_DAYS) {
      return { send: false, reason: "auto-pause-inactive" };
    }
    if (inactiveDays >= INACTIVITY_STEP_DOWN_DAYS) {
      effectiveFrequency = "WEEKLY";
    }
  }

  const clock = localClockParts(input.now, input.timeZone);
  if (input.lastSentLocalDay === clock.dayKey) {
    return { send: false, reason: "already-sent-today", localDay: clock.dayKey };
  }
  if (!isScheduledWeekday(effectiveFrequency, clock.weekday)) {
    return { send: false, reason: "not-scheduled-day", localDay: clock.dayKey };
  }
  if (clock.hour !== input.sendHourLocal) {
    return { send: false, reason: "not-send-hour", localDay: clock.dayKey };
  }
  if (input.reminderSentToday) {
    return { send: false, reason: "reminder-stacked", localDay: clock.dayKey };
  }

  return { send: true, localDay: clock.dayKey, effectiveFrequency };
}

function isMeaningful(candidate: DigestCandidate): boolean {
  if (candidate.kind === "highlight") {
    const quoteLen = candidate.body.trim().length;
    const noteLen = candidate.note?.trim().length ?? 0;
    return quoteLen >= MIN_TEXT_LENGTH || noteLen >= MIN_TEXT_LENGTH;
  }
  if (candidate.kind === "code") {
    const trimmed = candidate.body.trim();
    if (trimmed.length < MIN_TEXT_LENGTH) return false;
    return trimmed.split(/\r?\n/).length <= MAX_CODE_LINES;
  }
  return candidate.body.trim().length >= MIN_TEXT_LENGTH;
}

type RankedCandidate = {
  candidate: DigestCandidate;
  score: number;
  isRecent: boolean;
};

function scoreCandidate(candidate: DigestCandidate, state: ItemStateSnapshot | undefined, now: Date): RankedCandidate {
  let score = KIND_WEIGHT[candidate.kind];
  if (candidate.kind === "highlight" && candidate.note && candidate.note.trim().length > 0) {
    score += 20; // Annotated highlights (25 total) sit at the top alongside learning logs.
  }

  const createdMs = candidate.createdAt.getTime();
  const isRecent = now.getTime() - createdMs <= FRESH_CUTOFF_DAYS * DAY_MS;

  if (!state) {
    score += 30; // Never sent yet -> treat as newly due after initial 1-day surface window.
  } else if (state.nextDueAt && state.nextDueAt.getTime() <= now.getTime()) {
    const overdueDays = Math.min(30, (now.getTime() - state.nextDueAt.getTime()) / DAY_MS);
    score += 25 + overdueDays;
  } else if (!state.lastSentAt) {
    score += 30;
  }

  if (state) {
    score -= Math.min(12, state.reviewCount * 1.5);
  }

  return { candidate, score, isRecent };
}

/**
 * Selects up to `count` varied, high-signal items for one email using spaced-repetition priority,
 * hard 14-day cooldowns, chapter caps, and a recent/older freshness mix.
 */
export function selectDigestItems(
  candidates: readonly DigestCandidate[],
  statesByKey: ReadonlyMap<string, ItemStateSnapshot>,
  options: SelectDigestOptions,
): DigestCandidate[] {
  const { count, now, force = false } = options;
  const cooldownCutoff = now.getTime() - HARD_COOLDOWN_DAYS * DAY_MS;
  const initialSurfaceCutoff = now.getTime() - SPACED_INTERVAL_DAYS[0] * DAY_MS;

  const eligible: RankedCandidate[] = [];
  for (const candidate of candidates) {
    if (!isMeaningful(candidate)) continue;
    const state = statesByKey.get(candidate.itemKey);
    if (state?.discardedAt) continue;

    if (!force) {
      if (state?.lastSentAt && state.lastSentAt.getTime() > cooldownCutoff) continue;
      // Wait 1 day before surfacing a brand-new item unless it is explicitly previewed.
      if (!state && candidate.createdAt.getTime() > initialSurfaceCutoff) continue;
    }

    eligible.push(scoreCandidate(candidate, state, now));
  }

  if (!force && eligible.length < MIN_ELIGIBLE_ITEMS) return [];
  if (eligible.length === 0) return [];

  eligible.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.candidate.createdAt.getTime() - a.candidate.createdAt.getTime();
  });

  const picked: DigestCandidate[] = [];
  const pickedKeys = new Set<string>();
  const chapterCounts = new Map<string, number>();
  const usedCourses = new Set<string>();

  const tryPick = (entry: RankedCandidate, preferNewCourse: boolean): boolean => {
    if (picked.length >= count) return false;
    if (pickedKeys.has(entry.candidate.itemKey)) return false;
    const chapCount = chapterCounts.get(entry.candidate.chapterId) ?? 0;
    if (chapCount >= MAX_PER_CHAPTER) return false;
    if (preferNewCourse && usedCourses.has(entry.candidate.courseSlug)) return false;

    picked.push(entry.candidate);
    pickedKeys.add(entry.candidate.itemKey);
    chapterCounts.set(entry.candidate.chapterId, chapCount + 1);
    usedCourses.add(entry.candidate.courseSlug);
    return true;
  };

  // Reserve a healthy mix of recent (<=14d) and older (>14d) items when both buckets exist.
  const recentBucket = eligible.filter((e) => e.isRecent);
  const olderBucket = eligible.filter((e) => !e.isRecent);
  if (recentBucket.length > 0 && olderBucket.length > 0 && count >= 3) {
    const recentTarget = Math.min(recentBucket.length, Math.ceil(count / 2));
    const olderTarget = Math.min(olderBucket.length, count - recentTarget);
    for (const entry of recentBucket) {
      if (picked.length >= recentTarget) break;
      if (!tryPick(entry, true)) tryPick(entry, false);
    }
    let olderAdded = 0;
    for (const entry of olderBucket) {
      if (olderAdded >= olderTarget) break;
      if (tryPick(entry, true) || tryPick(entry, false)) olderAdded += 1;
    }
  }

  // Pass 1: maximize course variety. Pass 2: fill remaining slots within chapter caps.
  for (const entry of eligible) {
    if (picked.length >= count) break;
    tryPick(entry, true);
  }
  for (const entry of eligible) {
    if (picked.length >= count) break;
    tryPick(entry, false);
  }

  return picked;
}
