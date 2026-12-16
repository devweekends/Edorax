import type { Prisma } from "../../generated/prisma/index.js";
import { prisma } from "../../db/prisma.js";
import { NotFoundError } from "../../utils/errors.js";
import type { CourseAnalyticsQuery } from "../../validations/admin.js";
import { CONFIRMED_ENROLLMENT_WHERE } from "../enrollment/lifecycle.js";
import {
  ENROLLMENT_STATUS_REASON_LABELS,
  STALLED_AFTER_DAYS,
  type CourseAnalyticsCategory,
  type CourseAnalyticsCourseRow,
  type CourseAnalyticsDropouts,
  type CourseAnalyticsMissingTracking,
  type CourseAnalyticsRatedCourse,
  type CourseAnalyticsRatings,
  type CourseAnalyticsSort,
  type CourseAnalyticsSummary,
  type CourseAnalyticsTag,
  type CourseAnalyticsTrendPoint,
  type CourseAnalyticsView,
} from "../../shared/api/course-analytics.js";
import { courseReviewTagLabel, courseReviewTagTone } from "../../shared/api/course-review-tags.js";
import { bucketKeyFor, bucketKeys, dayKey, percent, resolveWindow, topTerms } from "./course-analytics-helpers.js";

// Course performance, learner behaviour and review analytics for the admin dashboard. Everything is
// read from recorded tables: Enrollment (status, progress, dates), EnrollmentStatusEvent (when and why
// a status changed), DailyActivity (study seconds) and CourseRating (the public 1 to 5 star review
// with its tapped reasons). Nothing is precomputed.
//
// How the numbers are scoped by the date window:
//   - Enrollment metrics cover enrollments created in the window (a cohort), so the completion
//     rate is "of the people who enrolled in this window, how many finished".
//   - The completions line in the trend counts completions that happened in each bucket, whenever
//     the learner enrolled.
//   - Study time and active learners come from DailyActivity rows dated in the window.
//   - Reviews are those created in the window.
// Counts use groupBy so the database does the aggregation; only the per-day trend and study rows are
// bucketed in JS, as services/admin/metrics.ts does (the codebase does not use raw SQL).

const DAY_MS = 86_400_000;
const REVIEW_TEXT_SAMPLE = 2000;
const TAGGED_REVIEW_SAMPLE = 5000;
const RATED_LIST_SIZE = 5;

type CourseCounts = {
  enrollments: number;
  completions: number;
  inProgress: number;
  notStarted: number;
  dropped: number;
  stalled: number;
  progressSum: number;
};

const emptyCounts = (): CourseCounts => ({
  enrollments: 0,
  completions: 0,
  inProgress: 0,
  notStarted: 0,
  dropped: 0,
  stalled: 0,
  progressSum: 0,
});

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Started enrollments that were dropped or have gone quiet, as a share of every started enrollment. */
function dropoutRateOf(counts: Pick<CourseCounts, "completions" | "inProgress" | "dropped" | "stalled">): number | null {
  const started = counts.completions + counts.inProgress + counts.dropped;
  return percent(counts.dropped + counts.stalled, started);
}

const SORTS: Record<CourseAnalyticsSort, (row: CourseAnalyticsCourseRow) => number | null> = {
  enrollments: (row) => row.enrollments,
  completions: (row) => row.completions,
  completionRate: (row) => row.completionRate,
  dropoutRate: (row) => row.dropoutRate,
  rating: (row) => row.ratingAverage,
  reviews: (row) => row.reviewCount,
  studyHours: (row) => row.studySeconds,
};

export async function loadCourseAnalytics(query: CourseAnalyticsQuery, now: Date = new Date()): Promise<CourseAnalyticsView> {
  const window = resolveWindow(query, now);
  const sort: CourseAnalyticsSort = query.sort ?? "enrollments";
  const category: CourseAnalyticsCategory | null = query.category ?? null;
  const courseId = query.courseId ?? null;

  const courseWhere: Prisma.CourseWhereInput = {
    ...(courseId ? { id: courseId } : {}),
    ...(category ? { category } : {}),
  };
  const courses = await prisma.course.findMany({
    where: courseWhere,
    select: { id: true, slug: true, title: true, category: true, status: true },
    orderBy: { title: "asc" },
  });
  if (courseId && courses.length === 0) throw new NotFoundError("Course not found");

  // With no course or category filter every course is in scope, so skip a very long IN list.
  const scoped = Boolean(courseId || category);
  const courseFilter: { courseId?: { in: string[] } } = scoped ? { courseId: { in: courses.map((course) => course.id) } } : {};

  const inWindow = { gte: window.start, lt: window.endExclusive };
  const cohortWhere: Prisma.EnrollmentWhereInput = { ...courseFilter, ...CONFIRMED_ENROLLMENT_WHERE, createdAt: inWindow };
  const stalledBefore = new Date(now.getTime() - STALLED_AFTER_DAYS * DAY_MS);

  const [
    statusGroups,
    stalledGroups,
    learnerRows,
    enrollmentDates,
    completionDates,
    activity,
    firstActivity,
    ratingGroups,
    writtenGroups,
    reviewTexts,
    taggedRows,
    droppedEvents,
    firstStatusEvent,
  ] = await Promise.all([
    prisma.enrollment.groupBy({
      by: ["courseId", "status"],
      where: cohortWhere,
      _count: { _all: true },
      _sum: { percentComplete: true },
    }),
    prisma.enrollment.groupBy({
      by: ["courseId"],
      where: { ...cohortWhere, status: "IN_PROGRESS", lastActiveAt: { lt: stalledBefore } },
      _count: { _all: true },
    }),
    prisma.enrollment.findMany({
      where: cohortWhere,
      distinct: ["userId", "learnerProfileId"],
      select: { userId: true },
    }),
    prisma.enrollment.findMany({ where: cohortWhere, select: { createdAt: true } }),
    prisma.enrollment.findMany({
      where: { ...courseFilter, ...CONFIRMED_ENROLLMENT_WHERE, status: "COMPLETED", completedAt: inWindow },
      select: { completedAt: true },
    }),
    prisma.dailyActivity.findMany({
      where: { date: inWindow, enrollment: courseFilter },
      select: {
        date: true,
        activeSeconds: true,
        enrollment: { select: { courseId: true, userId: true, learnerProfileId: true } },
      },
    }),
    prisma.dailyActivity.aggregate({ _min: { date: true } }),
    prisma.courseRating.groupBy({
      by: ["courseId", "rating"],
      where: { ...courseFilter, createdAt: inWindow },
      _count: { _all: true },
    }),
    prisma.courseRating.groupBy({
      by: ["courseId"],
      where: { ...courseFilter, createdAt: inWindow, review: { not: null } },
      _count: { _all: true },
    }),
    prisma.courseRating.findMany({
      where: { ...courseFilter, createdAt: inWindow, review: { not: null } },
      orderBy: { createdAt: "desc" },
      take: REVIEW_TEXT_SAMPLE,
      select: { rating: true, review: true },
    }),
    prisma.courseRating.findMany({
      where: { ...courseFilter, createdAt: inWindow, tags: { isEmpty: false } },
      orderBy: { createdAt: "desc" },
      take: TAGGED_REVIEW_SAMPLE,
      select: { tags: true },
    }),
    prisma.enrollmentStatusEvent.findMany({
      where: { ...courseFilter, toStatus: "DROPPED", createdAt: inWindow },
      select: { createdAt: true, reason: true },
    }),
    prisma.enrollmentStatusEvent.aggregate({ _min: { createdAt: true } }),
  ]);

  // Enrollment counts per course.
  const counts = new Map<string, CourseCounts>();
  const countsFor = (id: string) => {
    const existing = counts.get(id);
    if (existing) return existing;
    const fresh = emptyCounts();
    counts.set(id, fresh);
    return fresh;
  };
  for (const group of statusGroups) {
    const entry = countsFor(group.courseId);
    const n = group._count._all;
    entry.enrollments += n;
    entry.progressSum += group._sum.percentComplete ?? 0;
    if (group.status === "COMPLETED") entry.completions += n;
    else if (group.status === "IN_PROGRESS") entry.inProgress += n;
    else if (group.status === "DROPPED") entry.dropped += n;
    else entry.notStarted += n;
  }
  for (const group of stalledGroups) countsFor(group.courseId).stalled += group._count._all;

  // Study time per course and per bucket.
  const studyByCourse = new Map<string, { seconds: number; learners: Set<string> }>();
  const allLearners = new Set<string>();
  let studySeconds = 0;
  const trend = new Map<
    string,
    { enrollments: number; completions: number; dropouts: number; learners: Set<string>; studySeconds: number }
  >();
  const keys = bucketKeys(window);
  for (const key of keys) trend.set(key, { enrollments: 0, completions: 0, dropouts: 0, learners: new Set(), studySeconds: 0 });
  const bucketOf = (date: Date) => trend.get(bucketKeyFor(date, window));

  for (const row of activity) {
    const learner = row.enrollment.userId ?? row.enrollment.learnerProfileId ?? "unknown";
    const course = studyByCourse.get(row.enrollment.courseId) ?? { seconds: 0, learners: new Set<string>() };
    course.seconds += row.activeSeconds;
    course.learners.add(learner);
    studyByCourse.set(row.enrollment.courseId, course);
    allLearners.add(learner);
    studySeconds += row.activeSeconds;
    const bucket = bucketOf(row.date);
    if (bucket) {
      bucket.learners.add(learner);
      bucket.studySeconds += row.activeSeconds;
    }
  }
  for (const row of enrollmentDates) {
    const bucket = bucketOf(row.createdAt);
    if (bucket) bucket.enrollments += 1;
  }
  for (const row of completionDates) {
    if (!row.completedAt) continue;
    const bucket = bucketOf(row.completedAt);
    if (bucket) bucket.completions += 1;
  }

  // Dropouts from the status history: how many in the window, per bucket, and what caused them.
  const reasonCounts = new Map<string, number>();
  for (const event of droppedEvents) {
    reasonCounts.set(event.reason, (reasonCounts.get(event.reason) ?? 0) + 1);
    const bucket = bucketOf(event.createdAt);
    if (bucket) bucket.dropouts += 1;
  }
  const dropouts: CourseAnalyticsDropouts = {
    total: droppedEvents.length,
    reasons: [...reasonCounts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([reason, count]) => ({ reason, label: ENROLLMENT_STATUS_REASON_LABELS[reason] ?? reason, count })),
    trackedSince: firstStatusEvent._min.createdAt ? dayKey(firstStatusEvent._min.createdAt) : null,
  };

  // Ratings per course, from one groupBy over (course, stars).
  const starsByCourse = new Map<string, number[]>();
  const distribution = [0, 0, 0, 0, 0];
  for (const group of ratingGroups) {
    const stars = starsByCourse.get(group.courseId) ?? [0, 0, 0, 0, 0];
    stars[group.rating - 1] = (stars[group.rating - 1] ?? 0) + group._count._all;
    starsByCourse.set(group.courseId, stars);
    distribution[group.rating - 1] = (distribution[group.rating - 1] ?? 0) + group._count._all;
  }
  const writtenByCourse = new Map(writtenGroups.map((group) => [group.courseId, group._count._all]));
  const ratingOf = (stars: number[] | undefined) => {
    const count = stars?.reduce((sum, n) => sum + n, 0) ?? 0;
    if (!stars || count === 0) return { average: null, count: 0 };
    return { average: round1(stars.reduce((sum, n, index) => sum + n * (index + 1), 0) / count), count };
  };

  const rows: CourseAnalyticsCourseRow[] = courses.map((course) => {
    const entry = counts.get(course.id) ?? emptyCounts();
    const study = studyByCourse.get(course.id);
    const rating = ratingOf(starsByCourse.get(course.id));
    return {
      id: course.id,
      slug: course.slug,
      title: course.title,
      category: course.category,
      status: course.status,
      enrollments: entry.enrollments,
      completions: entry.completions,
      inProgress: entry.inProgress,
      notStarted: entry.notStarted,
      dropped: entry.dropped,
      stalled: entry.stalled,
      completionRate: percent(entry.completions, entry.enrollments),
      averageProgress: entry.enrollments ? round1(entry.progressSum / entry.enrollments) : null,
      dropoutRate: dropoutRateOf(entry),
      activeLearners: study?.learners.size ?? 0,
      studySeconds: study?.seconds ?? 0,
      averageStudySecondsPerLearner: study && study.learners.size ? Math.round(study.seconds / study.learners.size) : null,
      ratingAverage: rating.average,
      reviewCount: rating.count,
      writtenReviewCount: writtenByCourse.get(course.id) ?? 0,
    };
  });

  // Rows with no value for the sort key go last; ties fall back to the title.
  const sortValue = SORTS[sort];
  rows.sort((a, b) => {
    const left = sortValue(a);
    const right = sortValue(b);
    if (left === null && right === null) return a.title.localeCompare(b.title);
    if (left === null) return 1;
    if (right === null) return -1;
    return right - left || a.title.localeCompare(b.title);
  });

  const total = [...counts.values()].reduce(
    (sum, entry) => ({
      enrollments: sum.enrollments + entry.enrollments,
      completions: sum.completions + entry.completions,
      inProgress: sum.inProgress + entry.inProgress,
      notStarted: sum.notStarted + entry.notStarted,
      dropped: sum.dropped + entry.dropped,
      stalled: sum.stalled + entry.stalled,
      progressSum: sum.progressSum + entry.progressSum,
    }),
    emptyCounts()
  );
  // One row per distinct (account, learner profile) pair, which is one row per learner.
  const enrolledLearners = learnerRows.length;

  const summary: CourseAnalyticsSummary = {
    totalCourses: courses.length,
    publishedCourses: courses.filter((course) => course.status === "PUBLISHED").length,
    enrolledLearners,
    enrollments: total.enrollments,
    completions: total.completions,
    inProgress: total.inProgress,
    notStarted: total.notStarted,
    completionRate: percent(total.completions, total.enrollments),
    averageProgress: total.enrollments ? round1(total.progressSum / total.enrollments) : null,
    dropoutRate: dropoutRateOf(total),
    activeLearners: allLearners.size,
    studySeconds,
    averageStudySecondsPerLearner: allLearners.size ? Math.round(studySeconds / allLearners.size) : null,
  };

  const rated: CourseAnalyticsRatedCourse[] = rows
    .filter((row) => row.ratingAverage !== null)
    .map((row) => ({ id: row.id, title: row.title, average: row.ratingAverage as number, count: row.reviewCount }));
  const totalReviews = distribution.reduce((sum, n) => sum + n, 0);
  const positive: string[] = [];
  const negative: string[] = [];
  for (const review of reviewTexts) {
    if (!review.review) continue;
    if (review.rating >= 4) positive.push(review.review);
    else if (review.rating <= 2) negative.push(review.review);
  }
  const tagCounts = new Map<string, number>();
  for (const row of taggedRows) {
    for (const key of new Set(row.tags)) tagCounts.set(key, (tagCounts.get(key) ?? 0) + 1);
  }
  const positiveTags: CourseAnalyticsTag[] = [];
  const negativeTags: CourseAnalyticsTag[] = [];
  for (const [key, count] of tagCounts) {
    const tone = courseReviewTagTone(key);
    if (!tone) continue;
    (tone === "positive" ? positiveTags : negativeTags).push({ key, label: courseReviewTagLabel(key), count });
  }
  const byCount = (a: CourseAnalyticsTag, b: CourseAnalyticsTag) => b.count - a.count || a.label.localeCompare(b.label);
  positiveTags.sort(byCount);
  negativeTags.sort(byCount);

  const ratings: CourseAnalyticsRatings = {
    totalReviews,
    writtenReviews: writtenGroups.reduce((sum, group) => sum + group._count._all, 0),
    average: totalReviews ? round1(distribution.reduce((sum, n, index) => sum + n * (index + 1), 0) / totalReviews) : null,
    distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: distribution[stars - 1] ?? 0 })),
    highestRated: [...rated].sort((a, b) => b.average - a.average || b.count - a.count).slice(0, RATED_LIST_SIZE),
    lowestRated: [...rated].sort((a, b) => a.average - b.average || b.count - a.count).slice(0, RATED_LIST_SIZE),
    mostReviewed: [...rated].sort((a, b) => b.count - a.count || b.average - a.average).slice(0, RATED_LIST_SIZE),
    positiveTerms: topTerms(positive),
    negativeTerms: topTerms(negative),
    positiveReviewCount: positive.length,
    negativeReviewCount: negative.length,
    taggedReviews: taggedRows.length,
    positiveTags,
    negativeTags,
  };

  const trendPoints: CourseAnalyticsTrendPoint[] = keys.map((date) => {
    const bucket = trend.get(date);
    return {
      date,
      enrollments: bucket?.enrollments ?? 0,
      completions: bucket?.completions ?? 0,
      dropouts: bucket?.dropouts ?? 0,
      activeLearners: bucket?.learners.size ?? 0,
      studySeconds: bucket?.studySeconds ?? 0,
    };
  });

  const studyTrackedSince = firstActivity._min.date ? dayKey(firstActivity._min.date) : null;

  return {
    window: { from: window.from, to: window.to, days: window.days, bucket: window.bucket },
    filters: { courseId, category, sort },
    summary,
    courses: rows,
    trend: trendPoints,
    dropouts,
    ratings,
    studyTrackedSince,
    missingTracking: missingTracking({
      studyTrackedSince,
      windowFrom: window.from,
      statusTrackedSince: dropouts.trackedSince,
      totalReviews,
      taggedReviews: taggedRows.length,
    }),
    generatedAt: now.toISOString(),
  };
}

/** What the dashboard cannot answer from the data recorded so far. Shown instead of a made-up number. */
function missingTracking(input: {
  studyTrackedSince: string | null;
  windowFrom: string;
  statusTrackedSince: string | null;
  totalReviews: number;
  taggedReviews: number;
}): CourseAnalyticsMissingTracking[] {
  const { studyTrackedSince, windowFrom, statusTrackedSince, totalReviews, taggedReviews } = input;
  const items: CourseAnalyticsMissingTracking[] = [];
  if (!statusTrackedSince || statusTrackedSince > windowFrom) {
    items.push({
      key: "dropout-events",
      metric: "Dropouts before status history began",
      reason: statusTrackedSince
        ? `Status changes are recorded from ${statusTrackedSince}. Dropouts before that day are missing, not zero. Earlier learners still count in the dropout rate through their current status.`
        : `No status change has been recorded yet, so dropouts cannot be dated. The dropout rate still uses each learner's current status (dropped, or no study for ${STALLED_AFTER_DAYS} days before finishing).`,
      requirement: "None for new activity: every change is recorded from now on. Earlier changes cannot be recovered.",
    });
  }
  if (totalReviews > 0 && taggedReviews === 0) {
    items.push({
      key: "review-themes",
      metric: "Feedback themes from tapped reasons",
      reason: "No review in this window has a reason tapped yet. Learners can now choose reasons on the review form; until they do, only word counts from written reviews are shown.",
      requirement: "None: themes appear here as learners submit or update reviews with reasons.",
    });
  }
  if (!studyTrackedSince || studyTrackedSince > windowFrom) {
    items.push({
      key: "study-time-history",
      metric: "Time spent learning before tracking began",
      reason: studyTrackedSince
        ? `Study time is recorded from ${studyTrackedSince}. Days before that count as zero, not as unknown.`
        : "No study time has been recorded yet.",
      requirement: "None for new activity. Earlier study time cannot be recovered.",
    });
  }
  return items;
}
