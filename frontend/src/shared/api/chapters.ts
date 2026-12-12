// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Wire contract for learner chapter actions under /api/v1/chapters/:chapterId.

/**
 * Response header set automatically by the API whenever a request updates chapter
 * progress or completion, so clients can refresh chapter state without guessing.
 */
export const CHAPTER_PROGRESS_UPDATED_HEADER = "x-chapter-progress-updated";

export type LearningLogSaveResult = { savedAt: string };

/** One question the learner answered in an earlier chapter, with the answer they submitted. */
export type EarlierAnswer = {
  /** Learning-log question id or open-question block id. */
  id: string;
  kind: "learning_log" | "open_question";
  question: string;
  answer: string;
  /** ISO time of the last save. */
  answeredAt: string;
};

export type EarlierAnswersChapter = {
  chapterId: string;
  chapterSlug: string;
  chapterTitle: string;
  answers: EarlierAnswer[];
};

/** Everything the learner already answered before the current chapter, oldest chapter first. */
export type EarlierAnswersResponse = { chapters: EarlierAnswersChapter[] };

export const CHAPTER_ERROR_CODES = {
  CHAPTER_LOCKED: "CHAPTER_LOCKED",
  CHECKPOINTS_INCOMPLETE: "CHECKPOINTS_INCOMPLETE",
  REFLECTION_INCOMPLETE: "REFLECTION_INCOMPLETE",
} as const;

export type ChapterAskStyle = "direct" | "socratic";
export type ChapterAskDepth = "simple" | "standard" | "deep";

export type ChapterGuidedAction = "auto" | "explain" | "quiz" | "voice" | "summarize" | "pause-only";
export type ChapterCheckpointSuggestedAction = "explain" | "quiz" | "summarize";

export type ChapterCheckpointItem = {
  startSentenceIndex: number;
  stopAfterSentenceIndex: number;
  topic: string;
  suggestedAction: ChapterCheckpointSuggestedAction;
};

export type ChapterCheckpointsResponse = {
  checkpoints: ChapterCheckpointItem[];
  remaining: number;
  dailyLimit: number;
};

export type ChapterDiagramKind = "flowchart" | "mindmap" | "sequence" | "timeline" | "comparison";
export type ChapterDiagramRequestKind = "auto" | ChapterDiagramKind;
export type ChapterDiagramNodeShape = "rect" | "rounded" | "diamond" | "pill";
export type ChapterDiagramTone = "accent" | "neutral" | "warm" | "cool" | "success";

export type ChapterDiagramNode = {
  id: string;
  label: string;
  detail?: string;
  shape?: ChapterDiagramNodeShape;
  tone?: ChapterDiagramTone;
};

export type ChapterDiagramEdge = {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
};

export type ChapterDiagramBranch = {
  label: string;
  tone?: Exclude<ChapterDiagramTone, "neutral">;
  children?: { label: string; detail?: string }[];
};

export type ChapterDiagramSequenceStep = {
  from: string;
  to: string;
  label: string;
  dashed?: boolean;
};

export type ChapterDiagramTimelineItem = {
  marker: string;
  title: string;
  detail?: string;
};

export type ChapterDiagramComparisonColumn = {
  title: string;
  items: string[];
};

export type ChapterDiagramData = {
  kind: ChapterDiagramKind;
  title: string;
  summary?: string;
  nodes?: ChapterDiagramNode[];
  edges?: ChapterDiagramEdge[];
  rootLabel?: string;
  branches?: ChapterDiagramBranch[];
  actors?: string[];
  steps?: ChapterDiagramSequenceStep[];
  events?: ChapterDiagramTimelineItem[];
  columns?: ChapterDiagramComparisonColumn[];
};

export type ChapterDiagramResponse = {
  diagram: ChapterDiagramData;
  remaining: number;
  dailyLimit: number;
};

export type PracticeQuizOption = {
  id: string;
  label: string;
};

export type PracticeQuizQuestion = {
  id: string;
  quizType: "single" | "multiple" | "true-false";
  prompt: string;
  options: PracticeQuizOption[];
  hints?: string[];
};

export type PracticeQuizGenerateResponse = {
  questions: PracticeQuizQuestion[];
  answerToken: string;
  remaining: number;
  dailyLimit: number;
};

export type PracticeQuizCheckItemResult = {
  id: string;
  selected: string[];
  isCorrect: boolean;
  correctOptionIds: string[];
  explanation: string;
  sourceHeading?: string;
};

export type PracticeQuizCheckResponse = {
  score: number;
  maxScore: number;
  results: PracticeQuizCheckItemResult[];
};

export type ChapterTeachBackVerdict = "strong" | "partial" | "needs_review";

export type ChapterTeachBackPromptResponse = {
  question: string;
  keyPoints: string[];
  rubricToken: string;
  remaining: number;
  dailyLimit: number;
};

export type ChapterTeachBackEvaluation = {
  verdict: ChapterTeachBackVerdict;
  feedback: string;
  missedPoint?: string;
  followUpTip?: string;
};

export type ChapterTeachBackEvaluateResponse = ChapterTeachBackEvaluation & {
  remaining: number;
  dailyLimit: number;
};

