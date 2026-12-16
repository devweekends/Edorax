// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Wire contract for GET /api/v1/admin/course-analytics. Dates are ISO strings (day buckets are YYYY-MM-DD, UTC).
// Every number is computed from existing tables (Enrollment, DailyActivity, CourseRating); nothing here is stored.

export const COURSE_ANALYTICS_RANGES = ["7", "30", "90", "365"] as const;
export type CourseAnalyticsRange = (typeof COURSE_ANALYTICS_RANGES)[number];

export const COURSE_ANALYTICS_CATEGORIES = ["TECH", "SOFT_SKILLS", "CLOUD_DEVOPS"] as const;
export type CourseAnalyticsCategory = (typeof COURSE_ANALYTICS_CATEGORIES)[number];

export const COURSE_ANALYTICS_SORTS = [
  "enrollments",
  "completions",
  "completionRate",
  "dropoutRate",
  "rating",
  "reviews",
  "studyHours",
] as const;
export type CourseAnalyticsSort = (typeof COURSE_ANALYTICS_SORTS)[number];

/** A learner who has not studied for this many days, and has not finished, counts as stalled. */
export const STALLED_AFTER_DAYS = 14;

/** Daily buckets up to this many days; longer windows are grouped into 7-day buckets. */
export const DAILY_BUCKET_MAX_DAYS = 90;

export type CourseAnalyticsWindow = {
  /** YYYY-MM-DD, inclusive. */
  from: string;
  /** YYYY-MM-DD, inclusive. */
  to: string;
  days: number;
  bucket: "day" | "week";
};

export type CourseAnalyticsSummary = {
  /** Courses matching the course and category filters (any status). */
  totalCourses: number;
  publishedCourses: number;
  /** Distinct learners with a confirmed enrollment created in the window. */
  enrolledLearners: number;
  /** Confirmed enrollments created in the window. */
  enrollments: number;
  /** Of those enrollments, how many have finished the course. */
  completions: number;
  /** Of those enrollments, how many are started and not finished. */
  inProgress: number;
  /** Of those enrollments, how many have not opened a lesson yet. */
  notStarted: number;
  /** Completed divided by enrollments, in percent; null when there are no enrollments. */
  completionRate: number | null;
  /** Average percent complete across those enrollments; null when there are none. */
  averageProgress: number | null;
  /** Started enrollments that were dropped or have gone quiet; null when nobody has started. */
  dropoutRate: number | null;
  /** Distinct learners with study time recorded in the window. */
  activeLearners: number;
  studySeconds: number;
  /** Study seconds divided by active learners; null when nobody studied. */
  averageStudySecondsPerLearner: number | null;
};

export type CourseAnalyticsCourseRow = {
  id: string;
  slug: string;
  title: string;
  category: CourseAnalyticsCategory;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  enrollments: number;
  completions: number;
  inProgress: number;
  notStarted: number;
  dropped: number;
  stalled: number;
  completionRate: number | null;
  averageProgress: number | null;
  dropoutRate: number | null;
  activeLearners: number;
  studySeconds: number;
  averageStudySecondsPerLearner: number | null;
  ratingAverage: number | null;
  reviewCount: number;
  /** Reviews that include written text. */
  writtenReviewCount: number;
};

export type CourseAnalyticsTrendPoint = {
  /** YYYY-MM-DD; the first day of the bucket. */
  date: string;
  enrollments: number;
  completions: number;
  /** Enrollments that moved to DROPPED in this bucket (from the status history). */
  dropouts: number;
  activeLearners: number;
  studySeconds: number;
};

/** Why enrollments were dropped, from the status history. History starts when it was first recorded. */
export type CourseAnalyticsDropouts = {
  /** Enrollments that moved to DROPPED in the window. */
  total: number;
  /** Cause codes, most common first. */
  reasons: Array<{ reason: string; label: string; count: number }>;
  /** Earliest day with a status change on record (YYYY-MM-DD); null when none has been recorded yet. */
  trackedSince: string | null;
};

export type CourseAnalyticsTag = { key: string; label: string; count: number };

export const ENROLLMENT_STATUS_REASON_LABELS: Record<string, string> = {
  ORG_CANCELLED: "Cancelled by the organization",
  STARTED: "Started learning",
  COMPLETED: "Completed",
  REACTIVATED: "Came back after dropping",
  REOPENED: "Reopened after completing",
};

export type CourseAnalyticsRatings = {
  totalReviews: number;
  /** Reviews with written text. */
  writtenReviews: number;
  average: number | null;
  /** Always five entries, 5 stars first. */
  distribution: Array<{ stars: number; count: number }>;
  /** Courses with at least one review in the window, best average first. */
  highestRated: CourseAnalyticsRatedCourse[];
  /** Same courses, worst average first. */
  lowestRated: CourseAnalyticsRatedCourse[];
  mostReviewed: CourseAnalyticsRatedCourse[];
  /** Words that come up most in written reviews, split by the star rating given. */
  positiveTerms: CourseAnalyticsTerm[];
  negativeTerms: CourseAnalyticsTerm[];
  /** How many written reviews fed each list (4 to 5 stars, and 1 to 2 stars). */
  positiveReviewCount: number;
  negativeReviewCount: number;
  /** Reviews in the window where the learner tapped at least one reason. */
  taggedReviews: number;
  /** Tapped reasons counted exactly, split by whether the reason is positive or negative. */
  positiveTags: CourseAnalyticsTag[];
  negativeTags: CourseAnalyticsTag[];
};

export type CourseAnalyticsRatedCourse = {
  id: string;
  title: string;
  average: number;
  count: number;
};

export type CourseAnalyticsTerm = { term: string; count: number };

/** Metrics the dashboard cannot compute today, and what would have to be recorded to compute them. */
export type CourseAnalyticsMissingTracking = {
  key: string;
  metric: string;
  reason: string;
  requirement: string;
};

export type CourseAnalyticsView = {
  window: CourseAnalyticsWindow;
  filters: {
    courseId: string | null;
    category: CourseAnalyticsCategory | null;
    sort: CourseAnalyticsSort;
  };
  summary: CourseAnalyticsSummary;
  courses: CourseAnalyticsCourseRow[];
  trend: CourseAnalyticsTrendPoint[];
  dropouts: CourseAnalyticsDropouts;
  ratings: CourseAnalyticsRatings;
  /** Earliest day with study time on record (YYYY-MM-DD), so a short history is not read as low engagement. */
  studyTrackedSince: string | null;
  missingTracking: CourseAnalyticsMissingTracking[];
  generatedAt: string;
};

/** Options for the course filter dropdown. */
export type CourseAnalyticsCourseOption = { id: string; title: string };
