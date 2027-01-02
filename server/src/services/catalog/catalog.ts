import { currentPeriod, coveredCourse, eligibleSeat } from "../learning-subscription.js";
import type { CatalogCourseSummary } from "../../shared/api/catalog.js";
import type { CatalogCourseWithPreview } from "../../types/first-chapter.js";
import { prisma } from "../../db/prisma.js";
import { NotFoundError } from "../../utils/errors.js";
import { resolveCourseFamily } from "../../shared/lib/course-tracks.js";
import { enrollmentGrantsContentAccess } from "../enrollment/lifecycle.js";
import { isCourseInstructor } from "../enrollment/own-course.js";
import { firstModulePreview } from "./first-chapter.js";
import { modulesForEnrollment, readReleaseContent, type ReleaseModule } from "../courses/releases.js";

const summarySelect = {
  id: true,
  slug: true,
  title: true,
  description: true,
  coverUrl: true,
  difficulty: true,
  estimatedHours: true,
  category: true,
  subcategory: true,
  tags: true,
  projectGoal: true,
  pricingType: true,
  priceCents: true,
  currency: true,
  mentorId: true,
  mentor: { select: { name: true } },
  ratingAverage: true,
  ratingCount: true,
  familySlug: true,
  variantFamily: true,
  activeReleaseId: true,
  _count: { select: { modules: { where: { archivedAt: null } }, chapters: { where: { archivedAt: null } } } },
} as const;

type ReleaseSource = { id: string; familySlug: string | null; variantFamily: unknown; activeReleaseId: string | null };

/**
 * The curriculum a new learner gets: the active release's default variant.
 * Republishing a changed lesson adds a new chapter row and keeps the old one live for learners
 * pinned to an earlier release, so counting live rows would list that lesson twice.
 * Returns null for a course with no release yet; callers then fall back to the live rows.
 */
async function activeReleaseModules(courses: ReleaseSource[]) {
  const releaseIds = courses.flatMap((course) => (course.activeReleaseId ? [course.activeReleaseId] : []));
  const releases = releaseIds.length
    ? await prisma.courseRelease.findMany({ where: { id: { in: releaseIds } }, select: { id: true, content: true, createdAt: true } })
    : [];
  const contentById = new Map(releases.map((release) => [release.id, release]));
  const result = new Map<string, { modules: ReleaseModule[]; releasedAt: string }>();
  for (const course of courses) {
    const release = course.activeReleaseId ? contentById.get(course.activeReleaseId) : undefined;
    if (!release) continue;
    const content = readReleaseContent(release.content);
    if (!content || !Object.keys(content.variants).length) continue;
    const family = resolveCourseFamily(course.familySlug, course.variantFamily);
    const { modules } = modulesForEnrollment(content, family, { variantSlug: null, moduleVersions: {} });
    result.set(course.id, { modules, releasedAt: release.createdAt.toISOString() });
  }
  return result;
}

/** Published courses. Anonymous visitors (the landing page) get no enrollment state. */
export async function listCatalog(userId: string | undefined): Promise<CatalogCourseSummary[]> {
  const courses = await prisma.course.findMany({
    where: { status: "PUBLISHED", visibility: "PUBLIC" },
    orderBy: { title: "asc" },
    select: summarySelect,
  });
  const enrollments = userId
    ? await prisma.enrollment.findMany({
        where: { userId, courseId: { in: courses.map((course) => course.id) } },
        select: { courseId: true, lifecycle: true, source: true, status: true },
      })
    : [];
  const subscribed = Boolean(await currentPeriod(userId));
  const lifecycleByCourse = new Map(enrollments.map((row) => {
    const included = subscribed && eligibleSeat(row);
    return [row.courseId, included ? "ACTIVE" : row.lifecycle] as const;
  }));

  const releaseModules = await activeReleaseModules(courses);

  return courses.map(({ mentor, mentorId: _mentorId, _count, familySlug: _family, variantFamily: _variants, activeReleaseId: _release, ...course }) => {
    const release = releaseModules.get(course.id);
    const modules = release?.modules;
    return {
      ...course,
      releasedAt: release?.releasedAt ?? null,
      instructorName: mentor.name,
      moduleCount: modules ? modules.length : _count.modules,
      chapterCount: modules ? modules.reduce((sum, module) => sum + module.chapters.length, 0) : _count.chapters,
      enrollmentLifecycle: lifecycleByCourse.get(course.id) ?? null,
    };
  });
}

export async function getCatalogCourse(courseSlug: string, userId: string | undefined): Promise<CatalogCourseWithPreview> {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: {
      ...summarySelect,
      status: true,
      visibility: true,
      organizationId: true,
      modules: {
        where: { archivedAt: null },
        orderBy: { order: "asc" },
        select: {
          id: true,
          title: true,
          order: true,
          chapters: {
            where: { archivedAt: null, publishedAt: { not: null } },
            orderBy: { order: "asc" },
            select: { id: true, title: true, order: true, estimatedMinutes: true },
          },
        },
      },
    },
  });
  if (!course || course.status !== "PUBLISHED") throw new NotFoundError("Course not found");
  if (course.visibility === "ORGANIZATION") {
    const member = userId && course.organizationId ? await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId: course.organizationId, userId } }, select: { userId: true } }) : null;
    if (!member) throw new NotFoundError("Course not found");
  }

  const enrollment = userId
    ? await prisma.enrollment.findUnique({
        where: { courseId_userId: { courseId: course.id, userId } },
        select: { lifecycle: true, userId: true, source: true, status: true },
      })
    : null;
  const { mentor, mentorId, _count, status: _status, visibility: _visibility, organizationId, familySlug: _family, variantFamily: _variants, activeReleaseId: _release, ...rest } = course;
  const release = (await activeReleaseModules([course])).get(course.id);
  const releaseModules = release?.modules;
  const modules = releaseModules
    ? releaseModules.map((module) => ({
        id: module.id,
        title: module.title,
        order: module.order,
        chapters: module.chapters.map((chapter) => ({
          id: chapter.id, title: chapter.title, order: chapter.order, estimatedMinutes: chapter.estimatedMinutes,
        })),
      }))
    : rest.modules;

  // Open to everyone on a public course; a course of one organization stays inside it.
  const previewModule = course.visibility === "PUBLIC" ? await firstModulePreview(course) : null;
  const included = enrollment && await coveredCourse(enrollment, course);

  return {
    ...rest,
    releasedAt: release?.releasedAt ?? null,
    modules,
    firstChapter: previewModule?.chapters[0] ?? null,
    previewModule,
    instructorName: mentor.name,
    moduleCount: modules.length,
    chapterCount: modules.reduce((sum, module) => sum + module.chapters.length, 0),
    enrollmentLifecycle: included ? "ACTIVE" : enrollment?.lifecycle ?? null,
    // The course's instructor opens it free (see own-course.ts), so the catalog never asks them to pay.
    access: included || isCourseInstructor(userId, { mentorId, organizationId })
      ? "active"
      : !enrollment
      ? "none"
      : enrollmentGrantsContentAccess(enrollment.lifecycle)
        ? "active"
        : enrollment.lifecycle === "PAYMENT_REQUIRED"
          ? "payment_required"
          : "none",
  };
}
