// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Quick reasons a learner can tap on a course review, next to the stars and the written text. The
// admin course analytics counts them exactly, so themes do not have to be guessed from free text.
// Add a reason by adding a line here; the key is what is stored, so never rename an existing one.

export const COURSE_REVIEW_TAGS = [
  { key: "clear_teaching", label: "Clear teaching", positive: true },
  { key: "great_projects", label: "Great projects", positive: true },
  { key: "well_paced", label: "Well paced", positive: true },
  { key: "good_value", label: "Good value", positive: true },
  { key: "up_to_date", label: "Up to date", positive: true },
  { key: "confusing", label: "Confusing", positive: false },
  { key: "too_hard", label: "Too hard", positive: false },
  { key: "too_easy", label: "Too easy", positive: false },
  { key: "too_long", label: "Too long", positive: false },
  { key: "outdated", label: "Outdated", positive: false },
  { key: "technical_issues", label: "Technical issues", positive: false },
] as const;

export type CourseReviewTagKey = (typeof COURSE_REVIEW_TAGS)[number]["key"];
export const COURSE_REVIEW_TAG_KEYS = COURSE_REVIEW_TAGS.map((tag) => tag.key) as [CourseReviewTagKey, ...CourseReviewTagKey[]];
export const COURSE_REVIEW_MAX_TAGS = 5;

export function courseReviewTagLabel(key: string): string {
  return COURSE_REVIEW_TAGS.find((tag) => tag.key === key)?.label ?? key;
}

/** Whether a stored key is a positive reason. Unknown keys (a tag removed later) count as neither. */
export function courseReviewTagTone(key: string): "positive" | "negative" | null {
  const tag = COURSE_REVIEW_TAGS.find((entry) => entry.key === key);
  if (!tag) return null;
  return tag.positive ? "positive" : "negative";
}
