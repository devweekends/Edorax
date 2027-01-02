import { z } from "zod";
import { id } from "./common.js";
import { params } from "./common.js";
import { MODULE_VERSION_NOTE_MAX } from "../shared/api/module-versions.js";
import { COURSE_REVIEW_MAX_TAGS, COURSE_REVIEW_TAG_KEYS } from "../shared/api/course-review-tags.js";
import {
  CHAPTER_SCORE_MAX_TAGS,
  CHAPTER_SCORE_TAG_KEYS,
  COURSE_SCORE_COMMENT_MAX,
  COURSE_SCORE_COMMENT_MIN,
  COURSE_SCORE_MAX,
  COURSE_SCORE_MIN,
  scoreNeedsReason,
} from "../shared/api/course-scores.js";

export const courseSlugParams = params("courseSlug");

export const chapterPathParams = z.object({ courseSlug: id, chapterSlug: id });

export const chooseVariantBody = z.object({ variantSlug: id });
export const chooseSpecialisationBody = z.object({ specialisationSlug: id });

export const courseRatingBody = z.object({
  /** 1–5 stars. */
  rating: z.number().int().min(1).max(5),
  /** Optional written review, shown publicly on the course page. */
  review: z.string().trim().max(1000).nullable().optional(),
  /**
   * Optional tapped reasons. Leave the field out to keep the reasons already saved; send an empty
   * list to clear them.
   */
  tags: z
    .array(z.enum(COURSE_REVIEW_TAG_KEYS))
    .max(COURSE_REVIEW_MAX_TAGS)
    .transform((keys) => [...new Set(keys)])
    .optional(),
});
export type CourseRatingBody = z.infer<typeof courseRatingBody>;

const scoreField = z.number().int().min(COURSE_SCORE_MIN).max(COURSE_SCORE_MAX);
const commentField = z.string().trim().max(COURSE_SCORE_COMMENT_MAX).default("");
const REASON_MESSAGE = `Add a few words (at least ${COURSE_SCORE_COMMENT_MIN} characters) so we know what to improve.`;

export const courseScoreBody = z
  .object({ score: scoreField, comment: commentField })
  .superRefine((value, ctx) => {
    if (scoreNeedsReason(value.score) && value.comment.length < COURSE_SCORE_COMMENT_MIN) {
      ctx.addIssue({ code: "custom", path: ["comment"], message: REASON_MESSAGE });
    }
  });
export type CourseScoreBody = z.infer<typeof courseScoreBody>;

/** A chapter pair score: a tapped reason or a few words is enough, and is required at 8 or lower. */
export const chapterScoreBody = z
  .object({
    chapterId: id,
    score: scoreField,
    comment: commentField,
    tags: z.array(z.enum(CHAPTER_SCORE_TAG_KEYS)).max(CHAPTER_SCORE_MAX_TAGS).default([]),
  })
  .superRefine((value, ctx) => {
    if (scoreNeedsReason(value.score) && value.tags.length === 0 && value.comment.length < COURSE_SCORE_COMMENT_MIN) {
      ctx.addIssue({ code: "custom", path: ["comment"], message: "Tap a reason or write a few words so we know what to improve." });
    }
  });
export type ChapterScoreBody = z.infer<typeof chapterScoreBody>;

/** "Not now" on the quick score for the pair of chapters that ends at this chapter. */
export const chapterScoreSnoozeBody = z.object({ chapterId: id });
export type ChapterScoreSnoozeBody = z.infer<typeof chapterScoreSnoozeBody>;

export const courseReviewsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(5),
  /** Only reviews with this star rating (the breakdown bars in the reviews pop-up). */
  stars: z.coerce.number().int().min(1).max(5).optional(),
  /** Search inside the written reviews. */
  q: z.string().trim().max(100).optional(),
});

export const modulePathParams = z.object({ courseSlug: id, moduleKey: id });
export const chooseModuleVersionBody = z.object({ versionKey: id });
export const moduleVersionFeedbackBody = z.object({
  /** The version the learner found better; `default` for the module's own lessons. */
  versionKey: id,
  note: z.string().trim().max(MODULE_VERSION_NOTE_MAX).nullable().optional(),
});
