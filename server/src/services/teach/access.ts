import { prisma } from "../../db/prisma.js";
import type { Prisma } from "../../generated/prisma/index.js";
import { ForbiddenError, NotFoundError } from "../../utils/errors.js";
import type { SessionUser } from "../../types/auth.js";

// Instructor access is scoped to courses the caller owns or teaches, including
// when the caller is an admin. Platform-wide administration uses admin routes.
// Return 404 when a course does not exist and 403 when it is outside that scope.

export type OwnedCourse = { id: string; slug: string; title: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; mentorId: string; organizationId: string | null };

const ownedSelect = { id: true, slug: true, title: true, status: true, mentorId: true, organizationId: true } as const;

async function assertOwner(user: SessionUser, course: OwnedCourse | null, access: "COURSE_CREATOR" | "SUBMISSION_EVALUATOR" = "COURSE_CREATOR"): Promise<OwnedCourse> {
  if (!course) throw new NotFoundError("Course not found");
  const organizationRole = course.organizationId ? await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId: course.organizationId, userId: user.id } }, select: { role: true } }) : null;
  const organizationCanTeach = organizationRole?.role === "ADMIN" || organizationRole?.role === "MENTOR";
  if (course.organizationId) {
    if (organizationCanTeach) return course;
    throw new ForbiddenError("You do not have access to this organization course.", "NOT_COURSE_MENTOR");
  }
  if (user.role !== "MENTOR" && user.role !== "ADMIN" && !organizationCanTeach) throw new ForbiddenError("You do not have access to this course.", "NOT_COURSE_MENTOR");
  if (course.mentorId === user.id) return course;
  const membership = await prisma.courseInstructor.findFirst({
    where: { courseId: course.id, userId: user.id, ...(access === "COURSE_CREATOR" ? { role: "COURSE_CREATOR" } : {}) },
    select: { id: true },
  });
  if (!membership) throw new ForbiddenError("You do not mentor this course.", "NOT_COURSE_MENTOR");
  return course;
}

export async function requireCourseById(user: SessionUser, courseId: string, access: "COURSE_CREATOR" | "SUBMISSION_EVALUATOR" = "COURSE_CREATOR"): Promise<OwnedCourse> {
  return assertOwner(user, await prisma.course.findUnique({ where: { id: courseId }, select: ownedSelect }), access);
}

export async function requireCourseBySlug(user: SessionUser, courseSlug: string, access: "COURSE_CREATOR" | "SUBMISSION_EVALUATOR" = "COURSE_CREATOR"): Promise<OwnedCourse> {
  return assertOwner(user, await prisma.course.findUnique({ where: { slug: courseSlug }, select: ownedSelect }), access);
}

/** Prisma `where` that scopes personal instructor queries strictly to personal courses (`organizationId: null`). */
export function mentoredCoursesWhere(user: SessionUser, access: "COURSE_CREATOR" | "SUBMISSION_EVALUATOR" = "COURSE_CREATOR"): Prisma.CourseWhereInput {
  const membership: Prisma.CourseInstructorWhereInput = access === "COURSE_CREATOR"
    ? { userId: user.id, role: "COURSE_CREATOR" }
    : { userId: user.id };
  return {
    organizationId: null,
    OR: [
      { mentorId: user.id },
      { instructors: { some: membership } },
    ],
  };
}

/** Prisma `where` for organization-owned courses where the caller is an organization admin or mentor. */
export function organizationCoursesWhere(user: SessionUser): Prisma.CourseWhereInput {
  return {
    organizationId: { not: null },
    organization: { members: { some: { userId: user.id, role: { in: ["ADMIN", "MENTOR"] } } } },
  };
}

export type OrganizationTeachScope = {
  role: "ADMIN" | "MENTOR";
  allCourseIds: string[];
  orgOwnedCourseIds: Set<string>;
  classMemberCoursePairs: Set<string>;
};

/**
 * Resolves courses and class-member pairs visible to an organization admin or mentor.
 * Admins see every course and class in the organization; mentors see org-owned courses
 * plus the classes they lead.
 */
export async function resolveOrganizationTeachScope(
  user: SessionUser,
  organizationId: string,
): Promise<OrganizationTeachScope> {
  const member = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId: user.id } },
    select: { role: true },
  });
  if (!member) throw new NotFoundError("Organisation not found");
  if (member.role !== "ADMIN" && member.role !== "MENTOR") {
    throw new ForbiddenError("Only an organisation admin or mentor can view this queue.", "ORGANIZATION_MENTOR_REQUIRED");
  }

  const [orgOwnedCourses, classes] = await Promise.all([
    prisma.course.findMany({
      where: { organizationId },
      select: { id: true },
    }),
    prisma.teachingClass.findMany({
      where: {
        organizationId,
        archivedAt: null,
        ...(member.role === "MENTOR" ? { teacherId: user.id } : {}),
      },
      select: {
        courses: { select: { courseId: true } },
        members: { select: { userId: true } },
      },
    }),
  ]);

  const orgOwnedCourseIds = member.role === "ADMIN" ? new Set(orgOwnedCourses.map((c) => c.id)) : new Set<string>();
  const allCourseIdSet = new Set(orgOwnedCourseIds);
  const classMemberCoursePairs = new Set<string>();

  for (const cls of classes) {
    for (const c of cls.courses) {
      allCourseIdSet.add(c.courseId);
      for (const m of cls.members) {
        classMemberCoursePairs.add(`${m.userId}:${c.courseId}`);
      }
    }
  }

  return {
    role: member.role,
    allCourseIds: [...allCourseIdSet],
    orgOwnedCourseIds,
    classMemberCoursePairs,
  };
}

/** True when user teaches an org class covering `(courseId, learnerId)` or leads the org as ADMIN owning `courseId`. */
export async function hasOrganizationLearnerAccess(
  userId: string,
  courseId: string,
  learnerId: string,
): Promise<boolean> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { organizationId: true },
  });
  if (course?.organizationId) {
    const member = await prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: course.organizationId, userId } },
      select: { role: true },
    });
    if (member?.role === "ADMIN") return true;
  }

  const cls = await prisma.teachingClass.findFirst({
    where: {
      archivedAt: null,
      courses: { some: { courseId } },
      members: { some: { userId: learnerId } },
      OR: [
        // A teacher's own class, or an org class where they still hold a staff role.
        // Removed or demoted teachers keep no learner access through an old class.
        { teacherId: userId, organizationId: null },
        { teacherId: userId, organization: { members: { some: { userId, role: { in: ["ADMIN", "MENTOR"] } } } } },
        { organization: { members: { some: { userId, role: "ADMIN" } } } },
      ],
    },
    select: { id: true },
  });
  return Boolean(cls);
}

/**
 * Learner-facing scope for one course: personal courses use normal ownership;
 * organization admins see every learner, organization mentors only their own
 * class learners (or, without a learner, courses their classes cover).
 */
export async function requireCourseLearnerScope(
  user: SessionUser,
  courseId: string,
  learnerId?: string,
): Promise<OwnedCourse> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: ownedSelect });
  if (!course) throw new NotFoundError("Course not found");
  if (!course.organizationId) return assertOwner(user, course, "SUBMISSION_EVALUATOR");
  const member = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId: course.organizationId, userId: user.id } },
    select: { role: true },
  });
  if (member?.role === "ADMIN") return course;
  if (member?.role === "MENTOR") {
    if (learnerId) {
      if (await hasOrganizationLearnerAccess(user.id, courseId, learnerId)) return course;
    } else {
      const cls = await prisma.teachingClass.findFirst({
        where: {
          organizationId: course.organizationId,
          teacherId: user.id,
          archivedAt: null,
          courses: { some: { courseId } },
        },
        select: { id: true },
      });
      if (cls) return course;
    }
  }
  throw new ForbiddenError("You do not have access to this organization course.", "NOT_COURSE_MENTOR");
}

export async function requireCourseLearnerScopeBySlug(
  user: SessionUser,
  courseSlug: string,
  learnerId?: string,
): Promise<OwnedCourse> {
  const course = await prisma.course.findUnique({ where: { slug: courseSlug }, select: { id: true } });
  if (!course) throw new NotFoundError("Course not found");
  return requireCourseLearnerScope(user, course.id, learnerId);
}
