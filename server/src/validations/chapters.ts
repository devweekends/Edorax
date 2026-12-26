import { z } from "zod";
import { FEEDBACK_COMMENT_MAX, FEEDBACK_RATINGS, FEEDBACK_REASONS } from "../shared/api/ai-quality.js";
import { id, params } from "./common.js";

export const chapterParams = params("chapterId");

export const quizSubmitBody = z.object({
  answers: z
    .array(z.object({ blockId: id, selected: z.array(z.string()) }))
    .min(1)
    .max(100),
});
export type QuizSubmitBody = z.infer<typeof quizSubmitBody>;

export const checklistItemParams = z.object({ chapterId: id, itemId: z.string().min(1).max(200) });
export const checklistItemBody = z.object({ checked: z.boolean() });

export const learningLogBody = z.object({ answers: z.record(z.string(), z.string()) });

export const headingNoteParams = z.object({ chapterId: id, headingId: z.string().min(1).max(160) });
export const headingNoteBody = z.object({ body: z.string().max(2000) });

export const highlightColor = z.enum(["YELLOW", "GREEN", "BLUE", "PINK"]);
export const highlightIdParams = z.object({ highlightId: id });
export const highlightCreateBody = z.object({
  color: highlightColor.optional(),
  quote: z.string().min(1).max(500),
  prefix: z.string().max(100).nullable().optional(),
  suffix: z.string().max(100).nullable().optional(),
  occurrence: z.number().int().min(0).max(1000).optional(),
  note: z.string().max(5000).nullable().optional(),
});
export const highlightUpdateBody = z.object({
  color: highlightColor.optional(),
  note: z.string().max(5000).nullable().optional(),
});
export type HighlightCreateBody = z.infer<typeof highlightCreateBody>;
export type HighlightUpdateBody = z.infer<typeof highlightUpdateBody>;

export const askChapterBody = z.object({
  question: z.string().trim().min(3).max(500),
  /** Ask for the answer as a plain text stream instead of one JSON response. */
  stream: z.boolean().optional(),
  /** A follow-up carries the one turn before it; the service cuts both halves to size. */
  previous: z.object({ question: z.string().trim().min(1).max(500), answer: z.string().trim().min(1).max(6000) }).optional(),
  /** Id of the earlier exchange the follow-up continues; ignored unless it is the learner's own. */
  previousId: id.optional(),
});
export type AskChapterBody = z.infer<typeof askChapterBody>;

export const answerFeedbackParams = z.object({ chapterId: id, questionId: id });
/** Optional feedback on one answer. Reasons only make sense for a "not helpful" rating. */
export const answerFeedbackBody = z
  .object({
    rating: z.enum(FEEDBACK_RATINGS),
    reasons: z.array(z.enum(FEEDBACK_REASONS)).max(FEEDBACK_REASONS.length).optional(),
    comment: z.string().trim().max(FEEDBACK_COMMENT_MAX).optional(),
  })
  .refine((value) => value.rating === "NOT_HELPFUL" || !value.reasons?.length, {
    message: "Reasons can only be given with a not helpful rating.",
    path: ["reasons"],
  });
export type AnswerFeedbackBody = z.infer<typeof answerFeedbackBody>;

export const practiceQuizGenerateBody = z.object({
  count: z.number().int().min(1).max(5).optional(),
  focus: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  excludePrompts: z.array(z.string().trim().min(1).max(300)).max(15).optional(),
});
export type PracticeQuizGenerateBody = z.infer<typeof practiceQuizGenerateBody>;

export const practiceQuizCheckBody = z.object({
  answerToken: z.string().trim().min(1).max(16_000),
  answers: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(40),
        selected: z.array(z.string().trim().min(1).max(40)).max(10),
      })
    )
    .min(1)
    .max(5),
});
export type PracticeQuizCheckBody = z.infer<typeof practiceQuizCheckBody>;

