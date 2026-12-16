import { z } from "zod";
import { AI_QUALITY_LIMITS, HUMAN_REVIEW_FLAGS, INTERACTION_FILTER_FLAGS, QUESTION_CATEGORIES } from "../shared/api/ai-quality.js";
import { id } from "./common.js";

// Query and body schemas for the admin AI answer quality endpoints (docs/18-ai-answer-quality.mdx).

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    // An impossible date such as 2026-02-30 gives an invalid Date, and toISOString() would throw on it.
    return (
      !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
    );
  }, "That is not a real date");

const DAY_MS = 86_400_000;

const rangeShape = { from: day.optional(), to: day.optional(), courseId: id.optional() };

function checkRange(value: { from?: string; to?: string }, ctx: z.RefinementCtx) {
  if (!value.from || !value.to) return;
  const span = (Date.parse(`${value.to}T00:00:00.000Z`) - Date.parse(`${value.from}T00:00:00.000Z`)) / DAY_MS + 1;
  if (span < 1) ctx.addIssue({ code: "custom", path: ["to"], message: "The end date is before the start date" });
  else if (span > AI_QUALITY_LIMITS.maxRangeDays) {
    ctx.addIssue({ code: "custom", path: ["to"], message: `Choose a range of at most ${AI_QUALITY_LIMITS.maxRangeDays} days` });
  }
}

export const aiQualityRangeQuery = z.object(rangeShape).superRefine(checkRange);
export type AiQualityRangeQuery = z.infer<typeof aiQualityRangeQuery>;

export const frequentQuestionsQuery = z
  .object({ ...rangeShape, sort: z.enum(["count", "negative"]).default("count"), limit: z.coerce.number().int().min(1).max(50).default(20) })
  .superRefine(checkRange);
export type FrequentQuestionsQuery = z.infer<typeof frequentQuestionsQuery>;

export const interactionsQuery = z
  .object({
    ...rangeShape,
    chapterId: id.optional(),
    category: z.enum(QUESTION_CATEGORIES).optional(),
    /** NONE means the learner gave no feedback. */
    rating: z.enum(["HELPFUL", "NOT_HELPFUL", "NONE"]).optional(),
    flag: z.enum(INTERACTION_FILTER_FLAGS).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).max(100).optional(),
  })
  .superRefine(checkRange);
export type InteractionsQuery = z.infer<typeof interactionsQuery>;

export const interactionParams = z.object({ questionId: id });

const score = z.number().int().min(1).max(5);

/** A human review. At least one score, issue or note is needed, so an empty form is not saved. */
export const reviewBody = z
  .object({
    accuracy: score.optional(),
    relevance: score.optional(),
    completeness: score.optional(),
    clarity: score.optional(),
    flags: z.array(z.enum(HUMAN_REVIEW_FLAGS)).max(HUMAN_REVIEW_FLAGS.length).default([]),
    note: z.string().trim().max(AI_QUALITY_LIMITS.reviewNoteMax).optional(),
  })
  .refine(
    (value) =>
      value.accuracy !== undefined ||
      value.relevance !== undefined ||
      value.completeness !== undefined ||
      value.clarity !== undefined ||
      value.flags.length > 0 ||
      Boolean(value.note),
    { message: "Add a score, an issue or a note before saving." }
  );
export type ReviewBody = z.infer<typeof reviewBody>;
