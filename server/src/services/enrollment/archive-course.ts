import type { EnrollStatus, EnrollmentLifecycle, EnrollmentSource } from "../../generated/prisma/index.js";
import type { ArchiveCourseResult } from "../../shared/api/catalog.js";
import { prisma } from "../../db/prisma.js";
import type { SessionUser } from "../../types/auth.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import { enrollmentGrantsContentAccess } from "./lifecycle.js";
import { isCourseInstructor } from "./own-course.js";

type ArchiveCheckCourse = {
  mentorId: string;
  organizationId?: string | null;
};

type ArchiveCheckEnrollment = {
  status: EnrollStatus;
  lifecycle: EnrollmentLifecycle;
  organizationId: string | null;
  source: EnrollmentSource;
};

/** Whether a learner can archive or unarchive this course enrollment in My learning. */
export function canLearnerArchiveEnrollment(
  userId: string,
  course: ArchiveCheckCourse,
  enrollment: ArchiveCheckEnrollment
): boolean {
  if (isCourseInstructor(userId, course)) return false;
  if (enrollment.organizationId !== null) return false;
  if (enrollment.source === "ORGANIZATION" || enrollment.source === "PATHMENT") return false;
  if (enrollment.status === "DROPPED") return false;
  return enrollmentGrantsContentAccess(enrollment.lifecycle);
}

/**
 * Archives a course in the learner's My learning view by setting `archivedAt` and ending any
 * running/paused study sessions while keeping access, progress, XP, and certificates intact.
 */
export async function archiveCourse(courseSlug: string, user: SessionUser): Promise<ArchiveCourseResult> {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: { id: true, slug: true, mentorId: true, organizationId: true },
  });
  if (!course) {
    throw new NotFoundError("Course not found");
  }

  if (isCourseInstructor(user.id, course)) {
    throw new ConflictError("Instructors cannot archive their own course.", "OWN_COURSE");
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { courseId_userId: { courseId: course.id, userId: user.id } },
    select: {
      id: true,
      status: true,
      lifecycle: true,
      organizationId: true,
      source: true,
      archivedAt: true,
    },
  });
  if (!enrollment || enrollment.status === "DROPPED" || !enrollmentGrantsContentAccess(enrollment.lifecycle)) {
    throw new NotFoundError("You are not enrolled in this course.", "NOT_ENROLLED");
  }

  if (
    enrollment.organizationId !== null ||
    enrollment.source === "ORGANIZATION" ||
    enrollment.source === "PATHMENT"
  ) {
    throw new ConflictError(
      "Courses assigned by an organization cannot be archived here.",
      "ORGANIZATION_ENROLLMENT"
    );
  }

  if (enrollment.archivedAt) {
    return {
      courseSlug: course.slug,
      archived: true,
      archivedAt: enrollment.archivedAt.toISOString(),
    };
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.studySession.updateMany({
      where: {
        enrollmentId: enrollment.id,
        status: { in: ["RUNNING", "PAUSED"] },
      },
      data: {
        status: "ENDED",
        endedAt: now,
      },
    });

    await tx.enrollment.update({
      where: { id: enrollment.id },
      data: { archivedAt: now },
    });
  });

  return {
    courseSlug: course.slug,
    archived: true,
    archivedAt: now.toISOString(),
  };
}

/** Restores an archived course back into the learner's active My learning view. */
export async function unarchiveCourse(courseSlug: string, user: SessionUser): Promise<ArchiveCourseResult> {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: { id: true, slug: true },
  });
  if (!course) {
    throw new NotFoundError("Course not found");
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { courseId_userId: { courseId: course.id, userId: user.id } },
    select: {
      id: true,
      status: true,
      lifecycle: true,
      archivedAt: true,
    },
  });
  if (!enrollment || enrollment.status === "DROPPED" || !enrollmentGrantsContentAccess(enrollment.lifecycle)) {
    throw new NotFoundError("You are not enrolled in this course.", "NOT_ENROLLED");
  }

  if (!enrollment.archivedAt) {
    return {
      courseSlug: course.slug,
      archived: false,
      archivedAt: null,
    };
  }

  await prisma.enrollment.update({
    where: { id: enrollment.id },
    data: { archivedAt: null },
  });

  return {
    courseSlug: course.slug,
    archived: false,
    archivedAt: null,
  };
}
