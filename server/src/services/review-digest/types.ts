import type { ReviewDigestFrequency, ReviewDigestItemCount } from "../../shared/api/review-digest.js";

export type DigestItemKind = "highlight" | "heading_note" | "learning_log" | "open_question" | "code";

export type DigestCandidate = {
  /** Stable unique key stored in ReviewDigestItemState.itemKey (<= 160 chars). */
  itemKey: string;
  kind: DigestItemKind;
  courseSlug: string;
  courseTitle: string;
  chapterId: string;
  chapterSlug: string;
  chapterTitle: string;
  headingId?: string | null;
  prompt?: string | null;
  body: string;
  note?: string | null;
  feedback?: string | null;
  language?: string | null;
  createdAt: Date;
};

export type ItemStateSnapshot = {
  reviewCount: number;
  lastSentAt: Date | null;
  nextDueAt: Date | null;
  discardedAt: Date | null;
};

export type CadenceEvaluationInput = {
  now: Date;
  timeZone: string;
  frequency: ReviewDigestFrequency;
  sendHourLocal: number;
  lastSentLocalDay: string | null;
  pausedAt: Date | null;
  lastActiveAt: Date | null;
  reminderSentToday: boolean;
};

export type CadenceDecision =
  | { send: true; localDay: string; effectiveFrequency: ReviewDigestFrequency }
  | {
      send: false;
      reason:
        | "off"
        | "paused"
        | "auto-pause-inactive"
        | "already-sent-today"
        | "not-scheduled-day"
        | "not-send-hour"
        | "reminder-stacked";
      localDay?: string;
    };

export type SelectDigestOptions = {
  count: ReviewDigestItemCount;
  now: Date;
  /** Preview mode: ignores the 3-item threshold and 14-day cooldown when sending manually. */
  force?: boolean;
};

export type ReviewDigestJobResult = {
  evaluated: number;
  sent: number;
  paused: number;
  skipped: Record<string, number>;
};
