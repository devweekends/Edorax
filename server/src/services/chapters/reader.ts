import type { ChapterReaderView } from "../../shared/api/reader.js";
import { applyTokens, contentTokenValues } from "../../shared/lib/content-tokens.js";
import { buildCourseTrack } from "../../shared/lib/course-tracks.js";
import { learningLogToAnswers, learningLogToChecklist, parseLearningLog } from "../../shared/lib/learning-log.js";
import { prisma } from "../../db/prisma.js";
import { NotFoundError } from "../../utils/errors.js";
import type { SessionUser } from "../../types/auth.js";
import { shouldBypassProgressGatingForCourse } from "../auth/seed-access.js";
import { requireBlockSubmissionAccess } from "../enrollment/api-learn-access.js";
import { loadChapterThread } from "../help/threads.js";
import { serializeHelpThread } from "../help/serialize.js";
import { chapterChecksLine, chapterNextLine, chapterOpenLine, latestChapterResponses } from "../progress/chapter-recap.js";
import { ensureChapterStarted } from "../progress/compute.js";
import { syllabusForEnrollment } from "../progress/enrollment-syllabus.js";
import { loadCourseGate } from "../progress/gate.js";
import { loadLearnerHabit } from "../progress/learner-habit.js";
import { milestoneReflectionGaps } from "../progress/reflection.js";
import { isCompletableBlock, previousChapterId } from "../progress/rules.js";
import {
  applyModuleVersions,
  readModuleVersionChoices,
  releaseForEnrollment,
  releaseModulesWithBlocks,
  upgradeEnrollmentToRelease,
  variantForRelease,
  readReleaseContent,
  redirectedChapterSlug,
} from "../courses/releases.js";
import { resolveCourseFamily } from "../../shared/lib/course-tracks.js";
import { findChapterIndex } from "./chapter-slug.js";
import { snoozesSinceLastScore } from "../courses/chapter-scores.js";
import { switchModuleVersionForChapter } from "../courses/module-versions.js";
import { chapterScoreRequired, chapterScoreSnoozeAllowed, courseScoreRequired } from "../../shared/api/course-scores.js";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Everything the chapter reader shows for the signed-in learner. Opening an
 * unlocked chapter also starts it and marks pending review feedback as seen.
 */
/** After a chapter score, the quick two-chapter score is not asked again for this long. */
const PAIR_SCORE_QUIET_MS = 24 * 60 * 60 * 1000;

export async function loadChapterReader(courseSlug: string, chapterSlug: string, user: SessionUser, retry = 0, forDownload = false): Promise<ChapterReaderView> {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: {
      id: true,
      slug: true,
      title: true,
      projectGoal: true,
      integrityMode: true,
      sequential: true,
      lockScope: true,
      familySlug: true,
      mentorId: true,
      organizationId: true,
      variantFamily: true,
      activeReleaseId: true,
      modules: {
        where: { archivedAt: null },
        orderBy: { order: "asc" },
        select: {
          id: true,
          order: true,
          title: true,
          chapters: {
            where: { archivedAt: null, publishedAt: { not: null } },
            orderBy: { order: "asc" },
            select: {
              id: true,
              slug: true,
              title: true,
              order: true,
              isMilestone: true,
              estimatedMinutes: true,
              readerMode: true,
              blocks: {
                where: { archivedAt: null },
                select: { type: true, required: true, archivedAt: true },
              },
            },
          },
        },
      },
    },
  });
  if (!course) throw new NotFoundError("Course not found");

  const enrollment = await requireBlockSubmissionAccess(course.id, user);

  // Move in-progress learners to the newest release on any chapter open, the same as the course
  // page does. Without this, a learner who opens a chapter link directly keeps reading the old
  // text of a chapter that a later release corrected.
  if (!forDownload && course.activeReleaseId && enrollment.releaseId !== course.activeReleaseId && enrollment.status !== "COMPLETED") {
    try {
      const upgraded = await prisma.$transaction((tx) =>
        upgradeEnrollmentToRelease(tx, enrollment.id, course.activeReleaseId!), { timeout: 60_000 });
      if (upgraded) enrollment.releaseId = course.activeReleaseId;
    } catch {
      // Keep the pinned release readable if the active release cannot accept this learner yet.
    }
  }

  const bypassLocking = shouldBypassProgressGatingForCourse(user, course);
  let selectedRelease = await releaseForEnrollment(course.id, enrollment, course.familySlug);
  let courseModules = selectedRelease ? await releaseModulesWithBlocks(selectedRelease.modules) : course.modules;

  let flatChapters = courseModules.flatMap((mod) =>
    mod.chapters.map((ch) => ({
      ...ch,
      moduleTitle: mod.title,
      moduleOrder: mod.order,
      blockCount: ch.blocks.filter((block) => isCompletableBlock(block)).length,
    }))
  );
  let index = findChapterIndex(flatChapters, chapterSlug);

  // Variant-only lessons 404 when the learner is on another track. Before the variant is locked,
  // switch to the track that owns the lesson so bookmarks still work. After lock, keep them on
  // their chosen track (do not silently move a grocery learner onto digital-goods).
  if (index === -1 && selectedRelease && !enrollment.variantLockedAt && enrollment.status !== "COMPLETED") {
    const content = readReleaseContent(selectedRelease.release.content);
    for (const [variantSlug, modules] of Object.entries(content.variants ?? {})) {
      if (variantSlug === selectedRelease.variant) continue;
      if (findChapterIndex(modules.flatMap((m) => m.chapters), chapterSlug) === -1) continue;
      if (enrollment.variantSlug !== variantSlug) {
        await prisma.enrollment.update({
          where: { id: enrollment.id },
          data: { variantSlug, variantChosenAt: enrollment.variantChosenAt ?? new Date() },
        });
        enrollment.variantSlug = variantSlug;
      }
      const resolved = applyModuleVersions(modules, readModuleVersionChoices(enrollment.moduleVersions));
      selectedRelease = { ...selectedRelease, variant: variantSlug, modules: resolved, allModules: modules };
      courseModules = await releaseModulesWithBlocks(resolved);
      flatChapters = courseModules.flatMap((mod) =>
        mod.chapters.map((ch) => ({
          ...ch,
          moduleTitle: mod.title,
          moduleOrder: mod.order,
          blockCount: ch.blocks.filter((block) => isCompletableBlock(block)).length,
        }))
      );
      index = findChapterIndex(flatChapters, chapterSlug);
      break;
    }
  }

  // A shared link can open a lesson from another version of a module. Switch that module to the
  // version that owns the lesson so the link works; a lesson in no version still 404s below.
  if (index === -1 && selectedRelease) {
    const choices = await switchModuleVersionForChapter(enrollment.id, selectedRelease.allModules, chapterSlug);
    if (choices) {
      enrollment.moduleVersions = choices;
      const resolved = applyModuleVersions(selectedRelease.allModules, choices);
      selectedRelease = { ...selectedRelease, modules: resolved };
      courseModules = await releaseModulesWithBlocks(resolved);
      flatChapters = courseModules.flatMap((mod) =>
        mod.chapters.map((ch) => ({
          ...ch,
          moduleTitle: mod.title,
          moduleOrder: mod.order,
          blockCount: ch.blocks.filter((block) => isCompletableBlock(block)).length,
        }))
      );
      index = findChapterIndex(flatChapters, chapterSlug);
    }
  }

  // A release that removed a lesson can name the lesson that replaced it, so an old link opens that
  // one. The page then moves to the returned address, the same as it does for a long-form link.
  if (index === -1 && selectedRelease) {
    const target = redirectedChapterSlug(readReleaseContent(selectedRelease.release.content), chapterSlug);
    if (target) index = findChapterIndex(flatChapters, target);
  }

  if (index === -1) throw new NotFoundError("Chapter not found");

  const chapter = flatChapters[index]!;
  const prev = flatChapters[index - 1];
  const next = flatChapters[index + 1];
  const link = (c: typeof chapter | undefined) =>
    c ? { slug: c.slug, title: c.title, moduleOrder: c.moduleOrder, order: c.order } : null;

  const [gate, syllabus] = await Promise.all([
    loadCourseGate(course.id, enrollment.id, { bypassLocking }),
    syllabusForEnrollment({ ...course, modules: courseModules }, enrollment.id, bypassLocking),
  ]);
  const { modules } = syllabus;

  const base = {
    course: {
      id: course.id,
      slug: course.slug,
      title: course.title,
      projectGoal: course.projectGoal,
      integrityMode: course.integrityMode,
    },
    chapter: {
      id: chapter.id,
      slug: chapter.slug,
      title: chapter.title,
      lessonLabel: `${pad(chapter.moduleOrder)}.${pad(chapter.order)}`,
      estimatedMinutes: chapter.estimatedMinutes,
      readerMode: chapter.readerMode,
      isMilestone: chapter.isMilestone,
      blockCount: chapter.blockCount,
    },
    prev: link(prev),
    next: link(next),
    modules,
    track: buildCourseTrack(
      course.variantFamily
        ? resolveCourseFamily(course.familySlug, course.variantFamily)
        : course.familySlug,
      enrollment,
    ),
  };

  const locked = !bypassLocking && (gate?.lockedIds.has(chapter.id) ?? false);
  if (locked) {
    const prevId = previousChapterId(gate?.orderedIds ?? [], chapter.id);
    const previous = (prevId ? flatChapters.find((c) => c.id === prevId) : prev) ?? null;
    return { ...base, locked: true, previous: previous ? { slug: previous.slug, title: previous.title } : null, content: null };
  }

  // The required 1 to 10 course score: from the third chapter on, a learner who has finished the
  // first chapters must score the course before opening a chapter they have not finished. The
  // first chapters, finished chapters, and the instructor preview never wait on it.
  if (!bypassLocking) {
    const completedHere = gate ? gate.orderedIds.filter((id) => gate.progressById.get(id) === "COMPLETED").length : enrollment.chaptersCompleted;
    const mustScore = courseScoreRequired({
      chapterIndex: index,
      chapterComplete: gate?.progressById.get(chapter.id) === "COMPLETED",
      chaptersCompleted: Math.max(completedHere, enrollment.chaptersCompleted),
      hasScore: Boolean(await prisma.courseScore.findUnique({
        where: { courseId_userId: { courseId: course.id, userId: user.id } },
        select: { id: true },
      })),
    });
    const chaptersCompleted = Math.max(completedHere, enrollment.chaptersCompleted);
    const continueFrom = prev ? { slug: prev.slug, title: prev.title } : null;
    if (mustScore) {
      return { ...base, locked: false, previous: null, scoreGate: { kind: "COURSE", chaptersCompleted, continueFrom }, content: null };
    }

    // After that, every second chapter: score the last two before opening the next one. Only the
    // pair right before this chapter is asked about, so a learner with a backlog is not stopped
    // once per missed pair.
    const anchor = flatChapters[index - 1];
    const before = flatChapters[index - 2];
    const done = (id: string) => gate?.progressById.get(id) === "COMPLETED";
    const pairInput = {
      chapterIndex: index,
      chapterComplete: done(chapter.id),
      previousTwoComplete: Boolean(anchor && before && done(anchor.id) && done(before.id)),
      hasScore: false,
    };
    if (anchor && before && chapterScoreRequired(pairInput)) {
      // A learner who has already scored a chapter of this course in the last day is not asked again
      // yet, so a long session is not interrupted every two chapters.
      const quietSince = new Date(Date.now() - PAIR_SCORE_QUIET_MS);
      const [pairScore, recentScore, pairSnoozed] = await Promise.all([
        prisma.chapterScore.findUnique({
          where: { userId_chapterId: { userId: user.id, chapterId: anchor.id } },
          select: { id: true },
        }),
        prisma.chapterScore.findFirst({
          where: { userId: user.id, courseId: course.id, updatedAt: { gte: quietSince } },
          select: { id: true },
        }),
        // "Not now" on this pair: it is not asked again, the next card comes two chapters later.
        prisma.chapterScoreSnooze.findUnique({
          where: { userId_chapterId: { userId: user.id, chapterId: anchor.id } },
          select: { id: true },
        }),
      ]);
      if (!pairScore && !recentScore && !pairSnoozed) {
        const canSnooze = chapterScoreSnoozeAllowed(await snoozesSinceLastScore(user.id, course.id));
        return {
          ...base,
          locked: false,
          previous: null,
          scoreGate: {
            kind: "CHAPTERS",
            chaptersCompleted,
            continueFrom,
            chapterId: anchor.id,
            titles: [before.title, anchor.title],
            quiz: anchor.readerMode === "QUIZ",
            canSnooze,
          },
          content: null,
        };
      }
    }
  }

  if (!forDownload) {
    try {
      await prisma.$transaction(async tx => { await ensureChapterStarted(tx, enrollment.id, chapter.id); });
    } catch (error) {
      if (error instanceof NotFoundError && retry === 0) return loadChapterReader(courseSlug, chapterSlug, user, 1);
      throw error;
    }
  }
  const startedEnrollment = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
  const expectedVariant = variantForRelease(resolveCourseFamily(course.familySlug, course.variantFamily), enrollment.variantSlug);
  if (retry === 0 && (expectedVariant !== variantForRelease(resolveCourseFamily(course.familySlug, course.variantFamily), startedEnrollment.variantSlug) ||
      (selectedRelease && selectedRelease.release.id !== startedEnrollment.releaseId))) {
    return loadChapterReader(courseSlug, chapterSlug, user, 1, forDownload);
  }

  const [content, currentProgress, helpThreadRow, habit, chapterResponses, predictBlocks, headingNotes, existingRating, highlights] = await Promise.all([
    prisma.chapter.findUnique({ where: { id: chapter.id }, select: { compiled: true, source: true } }),
    prisma.chapterProgress.findUnique({
      where: { enrollmentId_chapterId: { enrollmentId: enrollment.id, chapterId: chapter.id } },
      select: { learningLog: true, status: true, blocksCompleted: true, blocksTotal: true },
    }),
    loadChapterThread(user.id, chapter.id),
    loadLearnerHabit(user.id),
    prisma.response.findMany({
      where: { userId: user.id, enrollmentId: enrollment.id, status: { not: "DRAFT" }, block: { chapterId: chapter.id } },
      orderBy: { attempt: "desc" },
      select: { blockId: true, status: true, isCorrect: true },
    }),
    prisma.block.findMany({
      where: { chapterId: chapter.id, archivedAt: null, type: "PREDICT", required: true },
      select: { id: true },
    }),
    prisma.headingNote.findMany({ where: { userId: user.id, chapterId: chapter.id }, select: { headingId: true, body: true } }),
    prisma.courseRating.findUnique({
      where: { courseId_userId: { courseId: course.id, userId: user.id } },
      select: { id: true, rating: true, review: true },
    }),
    prisma.chapterHighlight.findMany({ where: { userId: user.id, chapterId: chapter.id }, select: { id: true, color: true, quote: true, prefix: true, suffix: true, occurrence: true, note: true } }),
  ]);
  if (!content) throw new NotFoundError("Chapter not found");

  if (!forDownload) await prisma.review.updateMany({
    where: { seenAt: null, response: { userId: user.id, block: { chapterId: chapter.id } } },
    data: { seenAt: new Date() },
  });
  if (!forDownload) {
    for (const mod of modules) {
      for (const ch of mod.chapters) {
        if (ch.id === chapter.id && ch.status === "NOT_STARTED") ch.status = "IN_PROGRESS";
      }
    }
  }

  // Placeholders resolve per learner at read time; the stored snapshot keeps them.
  const source = applyTokens(content.compiled ?? content.source, contentTokenValues(resolveCourseFamily(course.familySlug, course.variantFamily), startedEnrollment.variantSlug));
  const log = parseLearningLog(currentProgress?.learningLog);
  const chapterComplete = currentProgress?.status === "COMPLETED";
  const checkpointsCompleted = currentProgress?.blocksCompleted ?? 0;
  const checkpointsTotal = chapter.blockCount;
  const remaining = checkpointsTotal - checkpointsCompleted;
  const reflectionGaps =
    chapter.isMilestone && !chapterComplete && remaining <= 0
      ? milestoneReflectionGaps(source, currentProgress?.learningLog)
      : { checklistItems: 0, learningLogAnswers: 0 };
  const reflectionPending = reflectionGaps.checklistItems > 0 || reflectionGaps.learningLogAnswers > 0;
  const latest = latestChapterResponses(chapterResponses);
  const answeredIds = new Set(latest.map((response) => response.blockId));
  const predictGate = predictBlocks.length > 0;
  const moreThanHalfComplete =
    startedEnrollment.status === "COMPLETED" ||
    startedEnrollment.percentComplete > 50 ||
    (flatChapters.length > 0 && startedEnrollment.chaptersCompleted * 2 > flatChapters.length);
  const promptCourseRating =
    !forDownload &&
    moreThanHalfComplete &&
    !chapterComplete &&
    !existingRating &&
    !startedEnrollment.ratingDismissedAt;

  return {
    ...base,
    track: buildCourseTrack(course.variantFamily ? resolveCourseFamily(course.familySlug, course.variantFamily) : course.familySlug, startedEnrollment),
    locked: false,
    previous: null,
    content: {
      source,
      learningLogAnswers: learningLogToAnswers(log),
      checklistState: learningLogToChecklist(log),
      chapterComplete,
      canMarkComplete: !chapterComplete && remaining <= 0 && !reflectionPending,
      checkpointsCompleted,
      checkpointsTotal,
      nextLocked: !bypassLocking && course.sequential && !chapterComplete && Boolean(next) && (course.lockScope !== "MODULE" || next?.moduleOrder === chapter.moduleOrder),
      reflectionPending,
      reflectionGaps,
      recap: {
        checks: chapterChecksLine(checkpointsCompleted, checkpointsTotal),
        open: chapterOpenLine(latest),
        next: chapterNextLine(next?.title),
      },
      streakMilestone: habit.streakMilestone,
      headingNotes: Object.fromEntries(headingNotes.map((note) => [note.headingId, note.body])),
      highlights: highlights.map((h) => ({ id: h.id, color: h.color, quote: h.quote, prefix: h.prefix, suffix: h.suffix, occurrence: h.occurrence, note: h.note })),
      predictGate,
      predictRevealed: !predictGate || predictBlocks.every((block) => answeredIds.has(block.id)),
      helpThread: serializeHelpThread(helpThreadRow),
      promptCourseRating,
      myCourseRating: existingRating ? { rating: existingRating.rating, review: existingRating.review } : null,
      canRateCourse: !forDownload && moreThanHalfComplete,
    },
  };
}
