// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// The written review a learner leaves before a course counts as completed. The server enforces
// these limits; the web form reads the same numbers so its messages never disagree with the API.
// This is the public 1 to 5 star rating, separate from the internal 1 to 10 course score.

/** A written review must say at least this much, so "ok" or "good" does not finish a course. */
export const COURSE_REVIEW_MIN = 20;
/** The longest review the API stores (the column is free text; this keeps the public page readable). */
export const COURSE_REVIEW_MAX = 1000;

/** Stable code for a save that failed because the review was missing or too short at the end of a course. */
export const COURSE_REVIEW_ERROR_CODES = {
  REVIEW_REQUIRED: "COURSE_REVIEW_REQUIRED",
} as const;

/** What GET /api/v1/courses/:courseSlug/rating returns beside the learner's own rating. */
export type MyCourseRatingState = {
  rating: {
    rating: number;
    review: string | null;
    tags: string[];
    updatedAt: string;
  } | null;
  /**
   * True while a valid review still stands between this learner and a completed course.
   * False once reviewed, for courses finished before reviews were required, and when the course
   * has no public review page (not published) or belongs to the learner as its instructor.
   */
  reviewRequired: boolean;
};

/** A message for a review that cannot finish a course, or null when it is good enough. */
export function courseReviewProblem(review: string | null | undefined): string | null {
  const text = (review ?? "").trim();
  if (text.length === 0) {
    return `Write a short review of at least ${COURSE_REVIEW_MIN} characters to finish this course.`;
  }
  if (text.length < COURSE_REVIEW_MIN) {
    return `Your review needs at least ${COURSE_REVIEW_MIN} characters (${text.length} so far).`;
  }
  if (text.length > COURSE_REVIEW_MAX) {
    return `Keep your review to ${COURSE_REVIEW_MAX} characters or fewer (${text.length} now).`;
  }
  return null;
}

export function isValidCourseReview(review: string | null | undefined): boolean {
  return courseReviewProblem(review) === null;
}
