import { prisma } from "../../db/prisma.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import type { SessionUser } from "../../types/auth.js";
import {
  chapterScoreSnoozeAllowed,
  chapterScoreTagLabel,
  type ChapterScoreInput,
  type ChapterScoreView,
} from "../../shared/api/course-scores.js";
import { isCourseInstructor } from "../enrollment/own-course.js";
import { loadCourseGate } from "../progress/gate.js";
import { mirrorToFeedbackThread } from "./scores.js";

// The required 1 to 10 score for a pair of chapters, asked after every second chapter. It counts for
// both chapters of the pair, and its reason (tapped chips and or words) is mirrored into the
// instructor's feedback list like the course score.

/** What the instructor reads on the Feedback page: the words, then the tapped reasons. */
function feedbackBody(comment: string, tags: string[]): string {
  const reasons = tags.length ? `Reasons: ${tags.map(chapterScoreTagLabel).join(", ")}` : "";
  return [comment.trim(), reasons].filter(Boolean).join("\n\n");
}

export async function saveChapterScore(
  user: SessionUser,
  courseSlug: string,
  input: ChapterScoreInput,
): Promise<ChapterScoreView> {
  const course = await prisma.course.findUnique({ where: { slug: courseSlug }, select: { id: true, mentorId: true, organizationId: true } });
  if (!course) throw new NotFoundError("Course not found");
  if (isCourseInstructor(user.id, course)) {
    throw new ForbiddenError("You teach this course, so it is not scored by you.");
  }
  const enrollment = await prisma.enrollment.findUnique({
    where: { courseId_userId: { courseId: course.id, userId: user.id } },
    select: { id: true },
  });
  if (!enrollment) throw new ForbiddenError("Join the course before scoring its chapters.");

  const gate = await loadCourseGate(course.id, enrollment.id, { bypassLocking: true });
  const index = gate ? gate.orderedIds.indexOf(input.chapterId) : -1;
  if (!gate || index < 1) throw new BadRequestError("That chapter cannot be scored.");
  if (gate.progressById.get(input.chapterId) !== "COMPLETED") {
    throw new ForbiddenError("Finish the chapter before scoring it.");
  }
  const firstChapterId = gate.orderedIds[index - 1]!;

  const comment = input.comment.trim();
  const tags = [...new Set(input.tags)];
  const saved = await prisma.$transaction(async (tx) => {
    const existing = await tx.chapterScore.findUnique({
      where: { userId_chapterId: { userId: user.id, chapterId: input.chapterId } },
      select: { helpThreadId: true, score: true, comment: true, tags: true },
    });
    const changed =
      !existing ||
      existing.score !== input.score ||
      existing.comment !== comment ||
      existing.tags.join(",") !== tags.join(",");
    const threadId = await mirrorToFeedbackThread(tx, {
      existingThreadId: existing?.helpThreadId ?? null,
      courseId: course.id,
      userId: user.id,
      chapterId: input.chapterId,
      body: feedbackBody(comment, tags),
      changed,
    });
    return tx.chapterScore.upsert({
      where: { userId_chapterId: { userId: user.id, chapterId: input.chapterId } },
      create: {
        courseId: course.id,
        userId: user.id,
        chapterId: input.chapterId,
        firstChapterId,
        score: input.score,
        comment,
        tags,
        helpThreadId: threadId,
      },
      update: { firstChapterId, score: input.score, comment, tags, fromCourseScore: false, helpThreadId: threadId },
      select: { score: true, comment: true, tags: true, updatedAt: true },
    });
  });
  return { score: saved.score, comment: saved.comment, tags: saved.tags, updatedAt: saved.updatedAt.toISOString() };
}

/**
 * How many times the learner has put the quick score off in this course since they last gave one.
 * The cap on this number is what keeps scores coming in.
 */
export async function snoozesSinceLastScore(userId: string, courseId: string): Promise<number> {
  const last = await prisma.chapterScore.findFirst({
    where: { userId, courseId },
    orderBy: { updatedAt: "desc" },
    select: { updatedAt: true },
  });
  return prisma.chapterScoreSnooze.count({
    where: { userId, courseId, ...(last ? { createdAt: { gt: last.updatedAt } } : {}) },
  });
}

/**
 * "Not now" on the quick score for the pair of chapters ending at `chapterId`. The pair is not asked
 * about again, so the next card comes two chapters later. Once the learner has put the card off
 * twice in a row, the next one has to be answered.
 */
export async function snoozeChapterScore(user: SessionUser, courseSlug: string, input: { chapterId: string }): Promise<{ snoozed: true }> {
  const course = await prisma.course.findUnique({ where: { slug: courseSlug }, select: { id: true, mentorId: true, organizationId: true } });
  if (!course) throw new NotFoundError("Course not found");
  if (isCourseInstructor(user.id, course)) {
    throw new ForbiddenError("You teach this course, so it is not scored by you.");
  }
  const enrollment = await prisma.enrollment.findUnique({
    where: { courseId_userId: { courseId: course.id, userId: user.id } },
    select: { id: true },
  });
  if (!enrollment) throw new ForbiddenError("Join the course before scoring its chapters.");

  const gate = await loadCourseGate(course.id, enrollment.id, { bypassLocking: true });
  const index = gate ? gate.orderedIds.indexOf(input.chapterId) : -1;
  if (!gate || index < 1) throw new BadRequestError("That chapter cannot be put off.");
  if (gate.progressById.get(input.chapterId) !== "COMPLETED") {
    throw new ForbiddenError("Finish the chapter first.");
  }

  const existing = await prisma.chapterScoreSnooze.findUnique({
    where: { userId_chapterId: { userId: user.id, chapterId: input.chapterId } },
    select: { id: true },
  });
  if (existing) return { snoozed: true };
  if (!chapterScoreSnoozeAllowed(await snoozesSinceLastScore(user.id, course.id))) {
    throw new ForbiddenError("You have put this off twice already. Please give a quick score this time.");
  }
  await prisma.chapterScoreSnooze.create({ data: { courseId: course.id, userId: user.id, chapterId: input.chapterId } });
  return { snoozed: true };
}
