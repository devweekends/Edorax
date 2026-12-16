// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Wire types and constants for AI answer quality analytics (docs/18-ai-answer-quality.mdx).
// Owned by the server; the web app carries the copy that `pnpm sync-shared` writes.
import type { AdminPageInfo } from "./admin";

// ---- Question labels (rule-based, see services/ai/chapter-qa/analysis.ts) -------------------------

export const QUESTION_CATEGORIES = ["COURSE", "TECHNICAL", "CODING", "CONCEPT", "TROUBLESHOOTING", "GENERAL"] as const;
export type QuestionCategory = (typeof QUESTION_CATEGORIES)[number];

export const QUESTION_CATEGORY_LABELS: Record<QuestionCategory | "UNCATEGORIZED", string> = {
  COURSE: "Course-related",
  TECHNICAL: "Technical",
  CODING: "Programming and code",
  CONCEPT: "Concept explanation",
  TROUBLESHOOTING: "Troubleshooting",
  GENERAL: "General learning help",
  UNCATEGORIZED: "Not categorized (before tracking)",
};

/** Things a learner's wording suggests about the previous answer. Heuristic, never proof. */
export const QUESTION_SIGNALS = ["SIMPLIFY_REQUEST", "CORRECTION", "CLARIFICATION"] as const;
export type QuestionSignal = (typeof QUESTION_SIGNALS)[number];

export const QUESTION_SIGNAL_LABELS: Record<QuestionSignal, string> = {
  SIMPLIFY_REQUEST: "Asked for a simpler explanation",
  CORRECTION: "Said the answer was wrong",
  CLARIFICATION: "Asked for clarification",
};

// ---- Learner feedback on an answer ------------------------------------------------------------------

export const FEEDBACK_RATINGS = ["HELPFUL", "NOT_HELPFUL"] as const;
export type FeedbackRating = (typeof FEEDBACK_RATINGS)[number];

/** Why an answer was not helpful. Only allowed together with NOT_HELPFUL. */
export const FEEDBACK_REASONS = ["INCORRECT", "INCOMPLETE", "IRRELEVANT", "UNCLEAR"] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

export const FEEDBACK_REASON_LABELS: Record<FeedbackReason, string> = {
  INCORRECT: "Incorrect answer",
  INCOMPLETE: "Incomplete answer",
  IRRELEVANT: "Irrelevant answer",
  UNCLEAR: "Hard to understand",
};

export const FEEDBACK_COMMENT_MAX = 500;

export type AnswerFeedbackInput = {
  rating: FeedbackRating;
  reasons?: FeedbackReason[];
  comment?: string;
};

// ---- Evaluation ---------------------------------------------------------------------------------------

export const EVALUATOR_KINDS = ["RULE", "AI", "HUMAN"] as const;
export type EvaluatorKind = (typeof EVALUATOR_KINDS)[number];

export const EVALUATOR_LABELS: Record<EvaluatorKind, string> = {
  RULE: "Heuristic checks",
  AI: "AI evaluator",
  HUMAN: "Human review",
};

/** How well an answer agrees with the chapter text. A consistency check, not a verdict that the answer is correct. */
export const GROUNDEDNESS_LEVELS = ["SUPPORTED", "PARTIAL", "UNSUPPORTED", "NOT_COVERED"] as const;
export type Groundedness = (typeof GROUNDEDNESS_LEVELS)[number];

export const GROUNDEDNESS_LABELS: Record<Groundedness, string> = {
  SUPPORTED: "Agrees with the chapter",
  PARTIAL: "Partly agrees with the chapter",
  UNSUPPORTED: "Not supported by the chapter",
  NOT_COVERED: "The chapter does not cover this",
};

export const RULE_FLAGS = ["DECLINED", "TRUNCATED", "TOO_SHORT", "UNBALANCED_CODE_FENCE", "LOW_OVERLAP", "USES_HEADINGS", "LONG_SENTENCES"] as const;
export const AI_EVALUATION_FLAGS = ["OFF_TOPIC", "MISSES_QUESTION", "INCOMPLETE", "UNCLEAR", "CONTRADICTS_CHAPTER"] as const;
export const HUMAN_REVIEW_FLAGS = ["INCORRECT", "INCOMPLETE", "UNHELPFUL", "MISSED_INTENT"] as const;
export type HumanReviewFlag = (typeof HUMAN_REVIEW_FLAGS)[number];

export const EVALUATION_FLAG_LABELS: Record<string, string> = {
  DECLINED: "Assistant declined",
  TRUNCATED: "Answer looks cut off",
  TOO_SHORT: "Very short answer",
  UNBALANCED_CODE_FENCE: "Code block not closed",
  LOW_OVERLAP: "Few words in common with the question",
  USES_HEADINGS: "Uses headings (against the prompt rules)",
  LONG_SENTENCES: "Long sentences",
  OFF_TOPIC: "Off topic",
  MISSES_QUESTION: "Does not address the question",
  INCOMPLETE: "Incomplete",
  UNCLEAR: "Unclear",
  CONTRADICTS_CHAPTER: "Contradicts the chapter",
  INCORRECT: "Incorrect",
  UNHELPFUL: "Unhelpful",
  MISSED_INTENT: "Missed the learner's intent",
};

export const AI_QUALITY_LIMITS = {
  defaultRangeDays: 30,
  maxRangeDays: 366,
  reviewNoteMax: 1000,
  /** Chapters with fewer questions than this are not ranked, so one question cannot make a "problem topic". */
  minChapterSample: 5,
  excerptChars: 160,
} as const;

export type ReviewInput = {
  accuracy?: number;
  relevance?: number;
  completeness?: number;
  clarity?: number;
  flags: HumanReviewFlag[];
  note?: string;
};

// ---- Admin dashboard views ----------------------------------------------------------------------------

/** Inclusive calendar days (UTC), as YYYY-MM-DD. */
export type AiQualityRange = { from: string; to: string };

export type CountByKey = { key: string; count: number };

export type EvaluationSummary = {
  /** Exchanges with an evaluation of this kind. */
  evaluated: number;
  avgRelevance: number | null;
  avgCompleteness: number | null;
  avgClarity: number | null;
  /** Always null for RULE and AI evaluations: only a human review can set accuracy. */
  avgAccuracy: number | null;
  flags: CountByKey[];
};

export type AiQualityOverview = {
  range: AiQualityRange;
  courseId: string | null;
  retentionDays: number;
  totals: {
    questions: number;
    /** Answers recorded. Older rows and billed calls with no usable answer are not counted. */
    responses: number;
    activeUsers: number;
    avgQuestionsPerUser: number | null;
    declined: number;
    followUps: number;
    inputTokens: number;
    outputTokens: number;
  };
  latency: { measured: number; avgMs: number | null; p50Ms: number | null; p95Ms: number | null };
  feedback: {
    total: number;
    helpful: number;
    notHelpful: number;
    /** Share of feedback that was helpful (0 to 100). Learners who gave none are not counted. */
    helpfulPct: number | null;
    notHelpfulPct: number | null;
    /** Share of recorded answers that got any feedback (0 to 100). */
    responseRatePct: number | null;
  };
  coverage: { withText: number; textRemoved: number; beforeTracking: number };
  categories: CountByKey[];
  reasons: CountByKey[];
  daily: Array<{ date: string; questions: number; helpful: number; notHelpful: number; declined: number; avgLatencyMs: number | null }>;
  /** Questions by UTC hour 0 to 23, and by UTC weekday 0 (Sunday) to 6. */
  byHour: number[];
  byWeekday: number[];
  topChapters: Array<{
    courseId: string;
    chapterId: string;
    courseTitle: string | null;
    chapterTitle: string | null;
    questions: number;
    notHelpful: number;
    followUps: number;
  }>;
  evaluation: Record<EvaluatorKind, EvaluationSummary>;
};

export type FrequentQuestion = {
  /** The most recent wording of this question. */
  sample: string;
  category: string | null;
  count: number;
  learners: number;
  chapters: number;
  helpful: number;
  notHelpful: number;
};

export type FrequentQuestionsView = {
  range: AiQualityRange;
  sort: "count" | "negative";
  items: FrequentQuestion[];
};

export type LearningIssuesView = {
  range: AiQualityRange;
  courseId: string | null;
  minChapterSample: number;
  totals: {
    questions: number;
    followUps: number;
    followUpRatePct: number | null;
    simplifyRequests: number;
    corrections: number;
    clarifications: number;
    reportedIncorrect: number;
    reportedIncomplete: number;
    reportedIrrelevant: number;
    /** Learner and chapter pairs where the same question was asked at least twice. */
    repeatedQuestionGroups: number;
    learnersRepeating: number;
  };
  chapters: Array<{
    courseId: string;
    chapterId: string;
    courseTitle: string | null;
    chapterTitle: string | null;
    questions: number;
    learners: number;
    followUpRatePct: number | null;
    notHelpfulPct: number | null;
    feedback: number;
    simplifyRequests: number;
    repeatedQuestionGroups: number;
  }>;
};

export const INTERACTION_FILTER_FLAGS = ["REPEATED", "FOLLOW_UP", "DECLINED", "SIMPLIFY_REQUEST", "CORRECTION", "NEEDS_REVIEW"] as const;
export type InteractionFilterFlag = (typeof INTERACTION_FILTER_FLAGS)[number];

export type InteractionListItem = {
  id: string;
  createdAt: string;
  /** A stable pseudonym such as L-3fa9c1d2. Never a name or an email. */
  learner: string;
  courseId: string;
  courseTitle: string | null;
  chapterId: string;
  chapterTitle: string | null;
  /** First characters of the question, or null once the text was removed or was never stored. */
  questionExcerpt: string | null;
  category: string | null;
  rating: FeedbackRating | null;
  reasons: string[];
  signals: string[];
  declined: boolean;
  isFollowUp: boolean;
  latencyMs: number | null;
  contentAvailable: boolean;
  evaluated: Record<EvaluatorKind, boolean>;
};

export type InteractionList = { items: InteractionListItem[]; page: AdminPageInfo };

export type EvaluationView = {
  evaluator: EvaluatorKind;
  relevance: number | null;
  completeness: number | null;
  clarity: number | null;
  /** Set only by a human review. */
  accuracy: number | null;
  groundedness: Groundedness | null;
  flags: string[];
  rationale: Record<string, string>;
  model: string | null;
  updatedAt: string;
};

export type InteractionDetail = Omit<InteractionListItem, "questionExcerpt" | "contentAvailable"> & {
  question: string | null;
  answer: string | null;
  feedbackComment: string | null;
  feedbackAt: string | null;
  model: string | null;
  answerChars: number | null;
  inputTokens: number;
  outputTokens: number;
  /** Times this learner asked this same question (after normalising), this one included. Null once the text was removed. */
  learnerRepeats: number | null;
  followUpOf: { id: string; questionExcerpt: string | null } | null;
  contentPurgedAt: string | null;
  retentionDays: number;
  evaluations: EvaluationView[];
};
