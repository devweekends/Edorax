import { prisma } from "../../db/prisma.js";
import { flattenChapterIds, lockedChapterIdsInScope, lockPredecessorId } from "./rules.js";
import type { ProgressStatus } from "../../generated/prisma/index.js";
import { releaseForEnrollment } from "../courses/releases.js";
import { isCourseInstructor } from "../enrollment/own-course.js";

export class ChapterLockedError extends Error {
  constructor(
    public readonly chapterId: string,
    public readonly previousChapterId: string | null
  ) {
    super(`Chapter ${chapterId} is locked until the previous chapter is complete`);
    this.name = "ChapterLockedError";
  }
}

export async function loadCourseGate(
  courseId: string,
  enrollmentId: string,
  options?: { bypassLocking?: boolean }
) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      sequential: true,
      lockScope: true,
      mentorId: true,
      organizationId: true,
      familySlug: true,
      modules: {
        where: { archivedAt: null },
        orderBy: { order: "asc" },
        select: {
          order: true,
          chapters: {
            where: { archivedAt: null, publishedAt: { not: null } },
            orderBy: { order: "asc" },
            select: { id: true, order: true, slug: true, title: true },
          },
        },
      },
    },
  });
  if (!course) return null;
  const enrollment = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollmentId }, select: { userId: true, releaseId: true, variantSlug: true, moduleVersions: true } });
  const selected = await releaseForEnrollment(courseId, enrollment, course.familySlug);
  const modules = selected?.modules ?? course.modules;

  const progressRows = await prisma.chapterProgress.findMany({
    where: { enrollmentId },
    select: { chapterId: true, status: true },
  });
  const progressById = new Map<string, ProgressStatus>(
    progressRows.map((row) => [row.chapterId, row.status])
  );
  const orderedIds = flattenChapterIds(modules);
  // The instructor previews their own course, so no chapter is locked for them.
  const lockedIds = options?.bypassLocking || isCourseInstructor(enrollment.userId, course)
    ? new Set<string>()
    : lockedChapterIdsInScope(modules, progressById, course.sequential, course.lockScope);

  return {
    sequential: course.sequential,
    lockScope: course.lockScope,
    modules,
    orderedIds,
    progressById,
    lockedIds,
  };
}

export async function assertChapterUnlocked(args: {
  courseId: string;
  enrollmentId: string;
  chapterId: string;
  bypassLocking?: boolean;
}) {
  const gate = await loadCourseGate(args.courseId, args.enrollmentId);
  if (!gate) return;
  if (!gate.orderedIds.includes(args.chapterId)) throw new ChapterLockedError(args.chapterId, null);
  if (args.bypassLocking) return;
  if (!gate.lockedIds.has(args.chapterId)) return;
  throw new ChapterLockedError(args.chapterId, lockPredecessorId(gate.modules, args.chapterId, gate.lockScope));
}
