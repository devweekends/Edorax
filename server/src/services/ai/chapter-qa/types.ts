// What the chapter question endpoints return. The web app declares the same two shapes next to its panel.

export type ChapterQuestionStatus = {
  /** False when the feature is off or not set up; the reader hides the box. */
  available: boolean;
  /** Questions this learner has left today (UTC). */
  remaining: number;
  dailyLimit: number;
  /** The learner's own saved key pays, so there is no daily limit. */
  ownKey: boolean;
  /** Learners can save their own key on this server. */
  canUseOwnKey: boolean;
  /** The course's own starter questions (course.yaml assistant.starters); empty when it sets none. */
  starters: string[];
  /** Days the question and answer text is kept for administrators before it is removed. Shown to learners. */
  retentionDays: number;
};

export type ChapterQuestionAnswer = {
  answer: string;
  /** Id of the stored exchange, used to send optional feedback on this answer. */
  questionId: string;
  remaining: number;
  dailyLimit: number;
};
