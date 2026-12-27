import type { MentorCoursesView, TeachWorkspace } from "../../shared/api/teach.js";
import { prisma } from "../../db/prisma.js";
import type { SessionUser } from "../../types/auth.js";
import { loadInstructorAccessState } from "../instructor-access/status.js";
import { CONFIRMED_ENROLLMENT_WHERE } from "../enrollment/lifecycle.js";
import { mentoredCoursesWhere, organizationCoursesWhere } from "./access.js";
import { activityState, average } from "./helpers.js";
import { WAITING_ON_MENTOR_SELECT, countsAsOpenForMentor, isWaitingOnMentor } from "./help-waiting.js";
import { AI_GRADING_COURSE_SELECT, effectiveAiGrading } from "./ai-grading.js";
import { currentChapterCounts } from "./roster.js";

const sidebarCourseSelect = {
  id: true,
  slug: true,
  title: true,
  coverUrl: true,
  status: true,
  organizationId: true,
  familySlug: true,
  variantFamily: true,
  activeReleaseId: true,
  _count: {
    select: {
      chapters: { where: { archivedAt: null } },
      enrollments: { where: CONFIRMED_ENROLLMENT_WHERE },
    },
  },
  enrollments: { where: CONFIRMED_ENROLLMENT_WHERE, select: { pendingReviews: true } },
  helpThreads: { where: { status: "OPEN" as const }, select: { id: true, feedbackScope: true, ...WAITING_ON_MENTOR_SELECT } },
} as const;

/** Sidebar data for the instructor shell: personal courses plus org courses kept separate for org authoring. */
export async function loadTeachWorkspace(user: SessionUser): Promise<TeachWorkspace> {
  const [personalRows, orgRows, instructorAccess] = await Promise.all([
    prisma.course.findMany({
      where: mentoredCoursesWhere(user),
      orderBy: [{ updatedAt: "desc" }, { title: "asc" }],
      select: sidebarCourseSelect,
    }),
    prisma.course.findMany({
      where: organizationCoursesWhere(user),
      orderBy: [{ updatedAt: "desc" }, { title: "asc" }],
      select: sidebarCourseSelect,
    }),
    loadInstructorAccessState(user),
  ]);
  const chapterCounts = await currentChapterCounts([...personalRows, ...orgRows]);

  const toSidebarCourse = (course: (typeof personalRows)[number]) => ({
    id: course.id,
    slug: course.slug,
    title: course.title,
    coverUrl: course.coverUrl,
    status: course.status,
    organizationId: course.organizationId,
    /** Organization courses: pricing, discounts and earnings belong to the organization. */
    organizationOwned: course.organizationId !== null,
    chapterCount: chapterCounts.get(course.id) ?? 0,
    learnerCount: course._count.enrollments,
    pendingReviews: course.enrollments.reduce((sum, item) => sum + item.pendingReviews, 0),
    openHelpRequests: course.helpThreads.filter(countsAsOpenForMentor).length,
    // Same rule as the Feedback page (flagged threads and lesson reports), open ones only.
    openFeedback: course.helpThreads.filter((thread) => thread.feedbackScope !== null || thread.kind === "LESSON_REPORT").length,
  });

  return {
    instructorAccess,
    courses: personalRows.map(toSidebarCourse),
    organizationCourses: orgRows.map(toSidebarCourse),
  };
}

/** The "My courses" page: per-course cohort signals and totals across them. */
export async function loadMentorCourses(user: SessionUser): Promise<MentorCoursesView> {
  const account = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { zipImportEnabled: true } });
  const now = Date.now();
  const rows = await prisma.course.findMany({
    where: mentoredCoursesWhere(user),
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      coverUrl: true,
      status: true,
      updatedAt: true,
      sequential: true,
      integritySnapshots: true,
      familySlug: true,
      variantFamily: true,
      activeReleaseId: true,
      ...AI_GRADING_COURSE_SELECT,
      _count: { select: { chapters: { where: { archivedAt: null } } } },
      enrollments: {
        where: CONFIRMED_ENROLLMENT_WHERE,
        select: { status: true, percentComplete: true, pendingReviews: true, lastActiveAt: true },
      },
      helpThreads: { where: { status: "OPEN" }, select: WAITING_ON_MENTOR_SELECT },
    },
  });

  const chapterCounts = await currentChapterCounts(rows);
  const courses = rows.map((course) => ({
    id: course.id,
    slug: course.slug,
    title: course.title,
    description: course.description,
    coverUrl: course.coverUrl,
    status: course.status,
    chapterCount: chapterCounts.get(course.id) ?? 0,
    learnerCount: course.enrollments.length,
    averageProgress: average(course.enrollments.map((item) => item.percentComplete)),
    completedLearners: course.enrollments.filter((item) => item.status === "COMPLETED").length,
    pendingReviews: course.enrollments.reduce((sum, item) => sum + item.pendingReviews, 0),
    openHelpRequests: course.helpThreads.filter(isWaitingOnMentor).length,
    inactiveLearners: course.enrollments.filter(
      (item) => item.status === "IN_PROGRESS" && activityState(item.lastActiveAt, now) === "inactive"
    ).length,
    updatedAt: course.updatedAt.toISOString(),
    settings: {
      sequential: course.sequential,
      integritySnapshots: course.integritySnapshots,
      aiGrading: effectiveAiGrading(course),
      aiGradingOwn: course.aiReviewDraft !== null || course.aiInstantGrading !== null || course.aiGradingModel !== null,
    },
  }));

  return {
    courses,
    zipImportEnabled: account.zipImportEnabled,
    summary: {
      totalCourses: courses.length,
      publishedCourses: courses.filter((course) => course.status === "PUBLISHED").length,
      draftCourses: courses.filter((course) => course.status === "DRAFT").length,
      totalLearners: courses.reduce((sum, course) => sum + course.learnerCount, 0),
      pendingReviews: courses.reduce((sum, course) => sum + course.pendingReviews, 0),
      openHelpRequests: courses.reduce((sum, course) => sum + course.openHelpRequests, 0),
    },
  };
}
