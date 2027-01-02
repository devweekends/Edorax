// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Review tag keys are persisted with the rating. Keep existing keys stable.
export const COURSE_REVIEW_TAGS = [
  { key: "clear_teaching", label: "Clear teaching" },
  { key: "great_projects", label: "Great projects" },
  { key: "well_paced", label: "Well paced" },
  { key: "good_value", label: "Good value" },
  { key: "up_to_date", label: "Up to date" },
  { key: "confusing", label: "Confusing" },
  { key: "too_hard", label: "Too hard" },
  { key: "too_easy", label: "Too easy" },
  { key: "too_long", label: "Too long" },
  { key: "outdated", label: "Outdated" },
  { key: "technical_issues", label: "Technical issues" },
] as const;

export type CourseReviewTagKey = (typeof COURSE_REVIEW_TAGS)[number]["key"];
export const COURSE_REVIEW_TAG_KEYS = COURSE_REVIEW_TAGS.map((tag) => tag.key) as [CourseReviewTagKey, ...CourseReviewTagKey[]];
export const COURSE_REVIEW_MAX_TAGS = 5;
