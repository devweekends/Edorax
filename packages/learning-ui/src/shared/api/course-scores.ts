// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// The required 1 to 10 course score. Internal: it ranks courses for the team. It is separate from
// the public 1 to 5 star rating on the course page.

export const COURSE_SCORE_MIN = 1;
export const COURSE_SCORE_MAX = 10;
/** The learner is asked for a score once they have completed this many chapters of the course. */
export const COURSE_SCORE_AFTER_CHAPTERS = 2;
/** A short comment is enough, but a score of 8 or lower must come with one. */
export const COURSE_SCORE_COMMENT_MIN = 5;
export const COURSE_SCORE_COMMENT_MAX = 2000;
/** Scores up to this need a reason. 9 and 10 may be given without a comment. */
export const COURSE_SCORE_REASON_REQUIRED_UP_TO = 8;
/** After every this many chapters a learner scores that pair, from the third pair on. */
export const CHAPTER_SCORE_EVERY = 2;
/**
 * "Not now" on the quick score: how many times in a row a learner may put it off before the next
 * card has to be answered. A score given in between starts the count again, so scores keep coming.
 */
export const CHAPTER_SCORE_SNOOZES_IN_A_ROW = 2;
/** A chapter whose average falls below this is flagged on the reports. */
export const CHAPTER_ATTENTION_BELOW = 7;

export function scoreNeedsReason(score: number): boolean {
  return score <= COURSE_SCORE_REASON_REQUIRED_UP_TO;
}

/** Quick reasons a learner can tap instead of typing. `quizOnly` ones show for quiz chapters. */
export const CHAPTER_SCORE_TAGS = [
  { key: "clear", label: "Clear", positive: true, quizOnly: false },
  { key: "great_examples", label: "Great examples", positive: true, quizOnly: false },
  { key: "well_paced", label: "Well paced", positive: true, quizOnly: false },
  { key: "confusing", label: "Confusing", positive: false, quizOnly: false },
  { key: "too_hard", label: "Too hard", positive: false, quizOnly: false },
  { key: "too_easy", label: "Too easy", positive: false, quizOnly: false },
  { key: "too_long", label: "Too long", positive: false, quizOnly: false },
  { key: "broken", label: "Something broken", positive: false, quizOnly: false },
  { key: "unclear_questions", label: "Questions unclear", positive: false, quizOnly: true },
] as const;
export type ChapterScoreTagKey = (typeof CHAPTER_SCORE_TAGS)[number]["key"];
export const CHAPTER_SCORE_TAG_KEYS = CHAPTER_SCORE_TAGS.map((tag) => tag.key) as [ChapterScoreTagKey, ...ChapterScoreTagKey[]];
export const CHAPTER_SCORE_MAX_TAGS = 5;

export function chapterScoreTagLabel(key: string): string {
  return CHAPTER_SCORE_TAGS.find((tag) => tag.key === key)?.label ?? key;
}

/**
 * "Ready to market" signal on the admin ranking. A course needs at least this many scores and an
 * average at or above the bar. Tune the two numbers here; the API and the page both read them.
 */
export const COURSE_READY_MIN_SCORES = 10;
export const COURSE_READY_MIN_AVERAGE = 8;

export type CourseScoreView = {
  score: number;
  comment: string;
  chaptersCompleted: number;
  updatedAt: string;
};

export type CourseScoreInput = {
  score: number;
  comment: string;
};

/** Sent instead of a chapter when the learner has to score the course first. */
export type CourseScoreGate = {
  kind: "COURSE";
  chaptersCompleted: number;
  /** Where the learner can go back to while they decide. */
  continueFrom: { slug: string; title: string } | null;
};

/** Sent instead of a chapter when the learner has to score the last two chapters first. */
export type ChapterScoreGate = {
  kind: "CHAPTERS";
  chaptersCompleted: number;
  continueFrom: { slug: string; title: string } | null;
  /** The second chapter of the pair; the score is saved against it. */
  chapterId: string;
  titles: string[];
  /** Quiz chapters offer quiz specific reasons. */
  quiz: boolean;
  /** False once the learner has put the card off as many times in a row as is allowed. */
  canSnooze: boolean;
};

export type ScoreGate = CourseScoreGate | ChapterScoreGate;

export type ChapterScoreInput = {
  chapterId: string;
  score: number;
  comment: string;
  tags: ChapterScoreTagKey[];
};

export type ChapterScoreView = { score: number; comment: string; tags: string[]; updatedAt: string };

/** One course, with where it stands, for the reports page. */
export type CourseScoreReportChapter = {
  chapterId: string;
  moduleTitle: string | null;
  title: string;
  /** Position in the course, for example "02.03". */
  label: string;
  count: number;
  average: number | null;
  distribution: number[];
  tags: Array<{ key: string; label: string; count: number }>;
};

export type CourseScoreReportComment = {
  id: string;
  scope: "course" | "chapters";
  score: number;
  comment: string;
  tags: string[];
  chapterTitles: string[];
  learnerLabel: string;
  createdAt: string;
  status: "OPEN" | "RESOLVED" | null;
};

export type CourseScoreReport = {
  course: { id: string; slug: string; title: string; status: string };
  thresholds: { minScores: number; minAverage: number; attentionBelow: number };
  summary: {
    count: number;
    average: number | null;
    distribution: number[];
    readiness: CourseReadiness;
    enrolled: number;
    eligible: number;
  };
  chapters: CourseScoreReportChapter[];
  comments: CourseScoreReportComment[];
};

/**
 * Whether the learner must score the last two chapters before this chapter opens. Asked after every
 * second chapter, from the third pair on (the first pair is covered by the course score), and only
 * when both chapters of the pair are finished and the chapter being opened is not.
 */
export function chapterScoreRequired(input: {
  /** Zero-based position of the chapter being opened. */
  chapterIndex: number;
  chapterComplete: boolean;
  previousTwoComplete: boolean;
  hasScore: boolean;
}): boolean {
  if (input.hasScore || input.chapterComplete || !input.previousTwoComplete) return false;
  return input.chapterIndex >= CHAPTER_SCORE_EVERY * 2 && input.chapterIndex % CHAPTER_SCORE_EVERY === 0;
}

/** Whether "Not now" is still offered, given how many times it was used since the last score. */
export function chapterScoreSnoozeAllowed(snoozesSinceLastScore: number): boolean {
  return snoozesSinceLastScore < CHAPTER_SCORE_SNOOZES_IN_A_ROW;
}

/** Where a course stands against the "ready to market" bar. */
export type CourseReadiness = "NOT_RATED" | "EARLY" | "READY" | "NEEDS_WORK";

export type CourseScoreRankingRow = {
  courseId: string;
  slug: string;
  title: string;
  status: string;
  instructorLabel: string;
  enrolled: number;
  /** Learners who have completed enough chapters to be asked. */
  eligible: number;
  scoreCount: number;
  average: number | null;
  /** Index 0 is the count of 1s, index 9 the count of 10s. */
  distribution: number[];
  latestAt: string | null;
  readiness: CourseReadiness;
};

export type CourseScoreRanking = {
  thresholds: { minScores: number; minAverage: number };
  rows: CourseScoreRankingRow[];
  summary: { courses: number; rated: number; notRated: number; ready: number };
};

/**
 * Whether the learner must score the course before this chapter opens. The first chapters, any
 * chapter already finished, and every chapter after a score has been given stay open.
 */
export function courseScoreRequired(input: {
  /** Zero-based position of the chapter in the learner's course order. */
  chapterIndex: number;
  chapterComplete: boolean;
  chaptersCompleted: number;
  hasScore: boolean;
}): boolean {
  if (input.hasScore || input.chapterComplete) return false;
  if (input.chapterIndex < COURSE_SCORE_AFTER_CHAPTERS) return false;
  return input.chaptersCompleted >= COURSE_SCORE_AFTER_CHAPTERS;
}

export function courseReadiness(count: number, average: number | null): CourseReadiness {
  if (count === 0 || average === null) return "NOT_RATED";
  if (count < COURSE_READY_MIN_SCORES) return "EARLY";
  return average >= COURSE_READY_MIN_AVERAGE ? "READY" : "NEEDS_WORK";
}
