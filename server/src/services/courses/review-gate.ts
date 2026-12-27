import type { EnrollStatus, Prisma, PrismaClient } from "../../generated/prisma/index.js";
import { isValidCourseReview } from "../../shared/api/course-ratings.js";
import { xpKeys } from "../../shared/gamification/xp.js";
import { isCourseInstructor } from "../enrollment/own-course.js";

// A course counts as completed only once the learner has left a valid written review. This file
// answers one question for the places that decide completion: does a review still stand in the way?
// It never blocks access to lessons; it only holds back the COMPLETED status (see
// recomputeEnrollmentRollup in progress/compute.ts, the one place that sets it).

type Db = PrismaClient | Prisma.TransactionClient;

export type CourseReviewRequirement = {
  /** A review is part of finishing this enrollment. */
  applies: boolean;
  /** A valid written review is already on file for this learner and course. */
  satisfied: boolean;
};

const NOT_REQUIRED: CourseReviewRequirement = { applies: false, satisfied: false };

/**
 * Whether finishing this enrollment needs a review, and whether it has one.
 *
 * It does not apply, so nothing changes for the learner, when:
 * - the enrollment is already COMPLETED (finished before reviews were required, or already reviewed:
 *   a finished course is never reopened for this), or was dropped;
 * - the enrollment has no account yet (nobody to write the review);
 * - the course is not published, so it has no public review page to write to;
 * - the learner is the instructor of the course, whose review would only skew its rating;
 * - the learner already earned this course's completion before (a certificate or the one-time
 *   course XP award exists), for example after a curriculum update reopened it.
 */
export async function courseReviewRequirement(
  db: Db,
  enrollment: { id: string; userId: string | null; courseId: string; status: EnrollStatus },
): Promise<CourseReviewRequirement> {
  const { userId } = enrollment;
  if (!userId) return NOT_REQUIRED;
  if (enrollment.status === "COMPLETED" || enrollment.status === "DROPPED") return NOT_REQUIRED;

  const course = await db.course.findUnique({
    where: { id: enrollment.courseId },
    select: { status: true, mentorId: true, organizationId: true },
  });
  if (!course || course.status !== "PUBLISHED" || isCourseInstructor(userId, course)) return NOT_REQUIRED;

  // Queries run one after another: this also runs inside the progress transaction.
  const rating = await db.courseRating.findUnique({
    where: { courseId_userId: { courseId: enrollment.courseId, userId } },
    select: { review: true },
  });
  if (rating && isValidCourseReview(rating.review)) return { applies: true, satisfied: true };

  const certificate = await db.certificate.findUnique({ where: { enrollmentId: enrollment.id }, select: { id: true } });
  if (certificate) return NOT_REQUIRED;
  const earnedXp = await db.xpEntry.findUnique({
    where: { userId_sourceKey: { userId, sourceKey: xpKeys.course(enrollment.courseId) } },
    select: { id: true },
  });
  if (earnedXp) return NOT_REQUIRED;

  return { applies: true, satisfied: false };
}

/** True when every lesson may be done but a missing review still keeps the course from completing. */
export async function courseReviewBlocksCompletion(
  db: Db,
  enrollment: { id: string; userId: string | null; courseId: string; status: EnrollStatus },
): Promise<boolean> {
  const requirement = await courseReviewRequirement(db, enrollment);
  return requirement.applies && !requirement.satisfied;
}
