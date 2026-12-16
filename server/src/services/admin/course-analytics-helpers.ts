import {
  DAILY_BUCKET_MAX_DAYS,
  COURSE_ANALYTICS_RANGES,
  type CourseAnalyticsRange,
  type CourseAnalyticsTerm,
  type CourseAnalyticsWindow,
} from "../../shared/api/course-analytics.js";
import { BadRequestError } from "../../utils/errors.js";

// Pure helpers for the admin course analytics: the date window, its chart buckets, and the
// word counts over written reviews. No database access here, so each rule is unit-tested alone.

const DAY_MS = 86_400_000;
/** The longest window an admin can ask for (one year, both ends included). */
export const MAX_WINDOW_DAYS = 366;
export const DEFAULT_RANGE: CourseAnalyticsRange = "30";

export const dayKey = (date: Date) => date.toISOString().slice(0, 10);

const parseDay = (value: string): Date | null => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || dayKey(date) !== value ? null : date;
};

const startOfUtcDay = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

export type ResolvedWindow = CourseAnalyticsWindow & {
  /** First instant of the first day. */
  start: Date;
  /** First instant after the last day, for `lt` filters. */
  endExclusive: Date;
};

/**
 * The inclusive UTC-day window an analytics request covers. A custom `from` and `to` pair wins over
 * the preset range. Windows longer than a year, or ending before they start, are rejected.
 */
export function resolveWindow(
  input: { range?: CourseAnalyticsRange | undefined; from?: string | undefined; to?: string | undefined },
  now: Date = new Date()
): ResolvedWindow {
  let start: Date;
  let end: Date;

  if (input.from || input.to) {
    if (!input.from || !input.to) {
      throw new BadRequestError("Choose both a start and an end date.", "INVALID_WINDOW");
    }
    const from = parseDay(input.from);
    const to = parseDay(input.to);
    if (!from || !to) throw new BadRequestError("Use real dates such as 2026-12-31.", "INVALID_WINDOW");
    if (to < from) throw new BadRequestError("The end date is before the start date.", "INVALID_WINDOW");
    start = from;
    end = to;
  } else {
    const rangeDays = Number(input.range ?? DEFAULT_RANGE);
    if (!COURSE_ANALYTICS_RANGES.includes(String(rangeDays) as CourseAnalyticsRange)) {
      throw new BadRequestError("Unknown range.", "INVALID_WINDOW");
    }
    end = startOfUtcDay(now);
    start = new Date(end.getTime() - (rangeDays - 1) * DAY_MS);
  }

  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
  if (days > MAX_WINDOW_DAYS) {
    throw new BadRequestError(`Choose a window of ${MAX_WINDOW_DAYS} days or fewer.`, "INVALID_WINDOW");
  }

  return {
    from: dayKey(start),
    to: dayKey(end),
    days,
    bucket: days > DAILY_BUCKET_MAX_DAYS ? "week" : "day",
    start,
    endExclusive: new Date(end.getTime() + DAY_MS),
  };
}

/** The first day of the chart bucket a date falls into (the day itself, or its 7-day block). */
export function bucketKeyFor(date: Date, window: Pick<ResolvedWindow, "start" | "bucket">): string {
  if (window.bucket === "day") return dayKey(date);
  const offset = Math.floor((startOfUtcDay(date).getTime() - window.start.getTime()) / DAY_MS);
  const blockStart = Math.max(0, Math.floor(offset / 7) * 7);
  return dayKey(new Date(window.start.getTime() + blockStart * DAY_MS));
}

/** Every bucket in the window, oldest first, so a quiet day still shows as a zero. */
export function bucketKeys(window: Pick<ResolvedWindow, "start" | "days" | "bucket">): string[] {
  const step = window.bucket === "week" ? 7 : 1;
  const keys: string[] = [];
  for (let offset = 0; offset < window.days; offset += step) {
    keys.push(dayKey(new Date(window.start.getTime() + offset * DAY_MS)));
  }
  return keys;
}

/** A percentage with one decimal, or null when there is nothing to divide by. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

const STOP_WORDS = new Set(
  (
    "about above after again also always another because been before being below between both but cannot could course " +
    "courses does doing done down during each even ever every from further have having here however into itself just " +
    "learn learned learning like made make many more most much must myself never only other over really same should " +
    "some still such than that their them then there these they thing things this those through very want were what " +
    "when where which while will with would your yours edorax"
  ).split(" ")
);

/**
 * The words that appear in the most reviews (each review counts a word once). English only, which is
 * what the review box is written in today; words must be at least four letters and appear in two
 * reviews or more to count. This is a frequency list, not sentiment analysis.
 */
export function topTerms(texts: readonly string[], limit = 8): CourseAnalyticsTerm[] {
  const counts = new Map<string, number>();
  for (const text of texts) {
    const seen = new Set<string>();
    for (const match of text.toLowerCase().matchAll(/[a-z][a-z']{3,}/g)) {
      const word = match[0].replace(/'s$/, "");
      if (word.length < 4 || STOP_WORDS.has(word)) continue;
      seen.add(word);
    }
    for (const word of seen) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term, count]) => ({ term, count }));
}
