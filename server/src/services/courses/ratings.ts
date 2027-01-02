import { prisma } from "../../db/prisma.js";
import { ForbiddenError, NotFoundError, UnprocessableError } from "../../utils/errors.js";
import type { SessionUser } from "../../types/auth.js";
import { releaseForEnrollment } from "./releases.js";
import { enrollmentGrantsContentAccess } from "../enrollment/lifecycle.js";
import { recomputeEnrollmentRollup } from "../progress/compute.js";
import { courseReviewBlocksCompletion, courseReviewRequirement } from "./review-gate.js";
import {
  COURSE_REVIEW_ERROR_CODES,
  courseReviewProblem,
  type MyCourseRatingState,
} from "../../shared/api/course-ratings.js";

// Course ratings are the macro signal: one per learner, unlocked once the learner
// has finished more than half of the course, editable, and prompted once when
// moving to the next chapter. Lesson-level problems go through help/report instead.

export type CourseRatingView = {
  rating: number;
  review: string | null;
  /** Tapped reasons, keys from COURSE_REVIEW_TAGS. */
  tags: string[];
  updatedAt: string;
  /** True when this save finished the course (the review was the last thing missing). */
  courseCompleted?: boolean;
};

export type CourseReviewItem = {
  id: string;
  rating: number;
  review: string;
  /** The reviewer's full name, or the email prefix when the account has no name. */
  reviewer: string;
  /** The reviewer's profile picture, or null (the reader then shows their initial). */
  reviewerImage: string | null;
  createdAt: string;
};

export type CourseReviewsView = {
  average: number | null;
  count: number;
  distribution: Array<{ stars: number; count: number }>;
  items: CourseReviewItem[];
  /** Written reviews matching the current star/search filter (drives paging). */
  total: number;
  /** All written reviews for the course, ignoring any filter. */
  written: number;
  page: number;
  pageSize: number;
};

async function publishedCourse(courseSlug: string) {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: { id: true, status: true, familySlug: true },
  });
  if (!course || course.status !== "PUBLISHED") throw new NotFoundError("Course not found");
  return course;
}

/** The reviewer's full name, or the email prefix. A review is public under the name on the account. */
function reviewerLabel(user: { name: string | null; email: string }): string {
  const name = user.name?.trim().replace(/\s+/g, " ");
  return name || user.email.split("@")[0] || "Learner";
}

export async function saveCourseRating(
  user: SessionUser,
  courseSlug: string,
  input: { rating: number; review?: string | null | undefined; tags?: string[] | undefined },
): Promise<CourseRatingView> {
  const course = await publishedCourse(courseSlug);
  const enrollment = await prisma.enrollment.findUnique({
    where: { courseId_userId: { courseId: course.id, userId: user.id } },
    select: {
      id: true,
      status: true,
      lifecycle: true,
      chaptersCompleted: true,
      percentComplete: true,
      releaseId: true,
      variantSlug: true,
      moduleVersions: true,
    },
  });
  if (!enrollment) {
    throw new ForbiddenError("Complete more than half of the course before rating it.");
  }
  if (!enrollmentGrantsContentAccess(enrollment.lifecycle)) {
    throw new ForbiddenError("Finish enrolling in this course before rating it.");
  }

  const selected = await releaseForEnrollment(course.id, enrollment, course.familySlug);
  const totalChapters = selected
    ? selected.modules.reduce((sum, mod) => sum + mod.chapters.length, 0)
    : await prisma.chapter.count({
        where: {
          courseId: course.id,
          archivedAt: null,
          publishedAt: { not: null },
          module: { archivedAt: null },
        },
      });
  if (
    enrollment.status !== "COMPLETED" &&
    enrollment.percentComplete <= 50 &&
    (totalChapters <= 0 || enrollment.chaptersCompleted * 2 <= totalChapters)
  ) {
    throw new ForbiddenError("Complete more than half of the course before rating it.");
  }

  const review = input.review?.trim() || null;
  // At the end of a course the review is what completes it, so the server insists on a real one
  // here, whatever the browser sent. Earlier in the course (and after completion) it stays optional.
  const requirement = await courseReviewRequirement(prisma, {
    id: enrollment.id,
    userId: user.id,
    courseId: course.id,
    status: enrollment.status,
  });
  const completionStage =
    requirement.applies && totalChapters > 0 && enrollment.chaptersCompleted >= totalChapters;
  if (completionStage) {
    const problem = courseReviewProblem(review);
    if (problem) {
      throw new UnprocessableError(problem, COURSE_REVIEW_ERROR_CODES.REVIEW_REQUIRED, [problem]);
    }
  }

  const persist = () =>
    prisma.$transaction(
      async (tx) => {
        // The unique (course, learner) key makes this one row however many times it is sent.
        const row = await tx.courseRating.upsert({
          where: { courseId_userId: { courseId: course.id, userId: user.id } },
          create: { courseId: course.id, userId: user.id, rating: input.rating, review, tags: input.tags ?? [] },
          // Tags left out of the request keep their saved value, so an older client cannot erase them.
          update: { rating: input.rating, review, ...(input.tags ? { tags: input.tags } : {}) },
          select: { rating: true, review: true, tags: true, updatedAt: true },
        });
        // Keep the catalog aggregate in the same transaction as the write.
        const aggregate = await tx.courseRating.aggregate({
          where: { courseId: course.id },
          _avg: { rating: true },
          _count: { _all: true },
        });
        await tx.course.update({
          where: { id: course.id },
          data: { ratingAverage: aggregate._avg.rating, ratingCount: aggregate._count._all },
        });

        let courseCompleted = enrollment.status === "COMPLETED";
        if (completionStage) {
          // The review was the last thing missing: let the one completion routine finish the course
          // (status, XP, notification, certificate) in this same transaction.
          await recomputeEnrollmentRollup(tx, enrollment.id, { preserveActivity: true });
          const after = await tx.enrollment.findUniqueOrThrow({
            where: { id: enrollment.id },
            select: { status: true },
          });
          courseCompleted = after.status === "COMPLETED";
        }
        return { row, courseCompleted };
      },
      { timeout: 30_000 },
    );

  let saved: Awaited<ReturnType<typeof persist>>;
  try {
    saved = await persist();
  } catch (error) {
    // Two identical requests racing to create the first row: the loser retries as an update.
    if ((error as { code?: string } | null)?.code !== "P2002") throw error;
    saved = await persist();
  }

  return {
    rating: saved.row.rating,
    review: saved.row.review,
    tags: saved.row.tags,
    updatedAt: saved.row.updatedAt.toISOString(),
    courseCompleted: saved.courseCompleted,
  };
}

export async function getMyCourseRating(
  user: SessionUser,
  courseSlug: string,
): Promise<MyCourseRatingState> {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: { id: true },
  });
  if (!course) throw new NotFoundError("Course not found");
  const [row, enrollment] = await Promise.all([
    prisma.courseRating.findUnique({
      where: { courseId_userId: { courseId: course.id, userId: user.id } },
      select: { rating: true, review: true, tags: true, updatedAt: true },
    }),
    prisma.enrollment.findUnique({
      where: { courseId_userId: { courseId: course.id, userId: user.id } },
      select: { id: true, status: true },
    }),
  ]);
  const reviewRequired = enrollment
    ? await courseReviewBlocksCompletion(prisma, {
        id: enrollment.id,
        userId: user.id,
        courseId: course.id,
        status: enrollment.status,
      })
    : false;
  return {
    rating: row ? { rating: row.rating, review: row.review, tags: row.tags, updatedAt: row.updatedAt.toISOString() } : null,
    reviewRequired,
  };
}

export async function listCourseReviews(
  courseSlug: string,
  options: { page: number; pageSize: number; stars?: number; q?: string },
): Promise<CourseReviewsView> {
  const course = await publishedCourse(courseSlug);
  const written = { courseId: course.id, review: { not: null } };
  const search = options.q?.trim();
  const filtered = Boolean(options.stars || search);
  const where = filtered
    ? {
        courseId: course.id,
        ...(options.stars ? { rating: options.stars } : {}),
        review: search ? { not: null, contains: search, mode: "insensitive" as const } : { not: null },
      }
    : written;

  const [rows, total, writtenTotal, aggregate, groups] = await Promise.all([
    prisma.courseRating.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
      select: {
        id: true,
        rating: true,
        review: true,
        createdAt: true,
        user: { select: { name: true, email: true, image: true } },
      },
    }),
    prisma.courseRating.count({ where }),
    filtered ? prisma.courseRating.count({ where: written }) : null,
    prisma.courseRating.aggregate({
      where: { courseId: course.id },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.courseRating.groupBy({
      by: ["rating"],
      where: { courseId: course.id },
      _count: { _all: true },
    }),
  ]);

  const byStars = new Map(groups.map((group) => [group.rating, group._count._all]));
  return {
    average: aggregate._avg.rating,
    count: aggregate._count._all,
    distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: byStars.get(stars) ?? 0 })),
    items: rows
      .filter((row): row is typeof row & { review: string } => Boolean(row.review))
      .map((row) => ({
        id: row.id,
        rating: row.rating,
        review: row.review,
        reviewer: reviewerLabel(row.user),
        reviewerImage: row.user.image,
        createdAt: row.createdAt.toISOString(),
      })),
    total,
    written: writtenTotal ?? total,
    page: options.page,
    pageSize: options.pageSize,
  };
}

export type CourseRatingReport = {
  average: number | null;
  count: number;
  distribution: Array<{ stars: number; count: number }>;
  recent: Array<{ id: string; rating: number; review: string | null; reviewer: string; createdAt: string }>;
};

/** Instructor-facing summary: aggregate plus the latest written reviews. */
export async function loadCourseRatingReport(courseId: string): Promise<CourseRatingReport> {
  const [aggregate, groups, recent] = await Promise.all([
    prisma.courseRating.aggregate({ where: { courseId }, _avg: { rating: true }, _count: { _all: true } }),
    prisma.courseRating.groupBy({ by: ["rating"], where: { courseId }, _count: { _all: true } }),
    prisma.courseRating.findMany({
      where: { courseId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, rating: true, review: true, createdAt: true, user: { select: { name: true, email: true } } },
    }),
  ]);
  const byStars = new Map(groups.map((group) => [group.rating, group._count._all]));
  return {
    average: aggregate._avg.rating,
    count: aggregate._count._all,
    distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: byStars.get(stars) ?? 0 })),
    recent: recent.map((row) => ({
      id: row.id,
      rating: row.rating,
      review: row.review,
      reviewer: reviewerLabel(row.user),
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/** The learner said "Not now": remember it so the full prompt never returns. */
export async function dismissCourseRatingPrompt(
  user: SessionUser,
  courseSlug: string,
): Promise<{ dismissed: true }> {
  const course = await prisma.course.findUnique({ where: { slug: courseSlug }, select: { id: true } });
  if (!course) throw new NotFoundError("Course not found");
  await prisma.enrollment.updateMany({
    where: { courseId: course.id, userId: user.id },
    data: { ratingDismissedAt: new Date() },
  });
  return { dismissed: true };
}
