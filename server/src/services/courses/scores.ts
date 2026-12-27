import { prisma } from "../../db/prisma.js";
import { ForbiddenError, NotFoundError } from "../../utils/errors.js";
import type { SessionUser } from "../../types/auth.js";
import {
  COURSE_READY_MIN_AVERAGE,
  COURSE_READY_MIN_SCORES,
  COURSE_SCORE_AFTER_CHAPTERS,
  courseReadiness,
  type CourseScoreInput,
  type CourseScoreRanking,
  type CourseScoreView,
} from "../../shared/api/course-scores.js";
import type { Prisma } from "../../generated/prisma/index.js";
import { isCourseInstructor } from "../enrollment/own-course.js";
import { loadCourseGate } from "../progress/gate.js";

// The required 1 to 10 course score. A learner gives it once they have completed the first
// chapters, it can be changed later, and the written comment is mirrored into a help thread of
// kind COURSE_RATING so the instructor sees it on the feedback page and can resolve it.

function toView(row: { score: number; comment: string; chaptersCompleted: number; updatedAt: Date }): CourseScoreView {
  return {
    score: row.score,
    comment: row.comment,
    chaptersCompleted: row.chaptersCompleted,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function loadCourseScoreView(courseId: string, userId: string): Promise<CourseScoreView | null> {
  const row = await prisma.courseScore.findUnique({
    where: { courseId_userId: { courseId, userId } },
    select: { score: true, comment: true, chaptersCompleted: true, updatedAt: true },
  });
  return row ? toView(row) : null;
}

export async function getMyCourseScore(user: SessionUser, courseSlug: string): Promise<CourseScoreView | null> {
  const course = await prisma.course.findUnique({ where: { slug: courseSlug }, select: { id: true } });
  if (!course) throw new NotFoundError("Course not found");
  return loadCourseScoreView(course.id, user.id);
}

export async function saveCourseScore(
  user: SessionUser,
  courseSlug: string,
  input: CourseScoreInput,
): Promise<CourseScoreView> {
  const course = await prisma.course.findUnique({ where: { slug: courseSlug }, select: { id: true, mentorId: true, organizationId: true } });
  if (!course) throw new NotFoundError("Course not found");
  // The instructor scoring their own course would only skew the ranking.
  if (isCourseInstructor(user.id, course)) {
    throw new ForbiddenError("You teach this course, so it is not scored by you.");
  }
  const enrollment = await prisma.enrollment.findUnique({
    where: { courseId_userId: { courseId: course.id, userId: user.id } },
    select: { id: true, chaptersCompleted: true },
  });
  if (!enrollment || enrollment.chaptersCompleted < COURSE_SCORE_AFTER_CHAPTERS) {
    throw new ForbiddenError(`Finish ${COURSE_SCORE_AFTER_CHAPTERS} chapters before scoring this course.`);
  }

  const comment = input.comment.trim();
  const saved = await prisma.$transaction(async (tx) => {
    const existing = await tx.courseScore.findUnique({
      where: { courseId_userId: { courseId: course.id, userId: user.id } },
      select: { helpThreadId: true, score: true, comment: true },
    });
    const changed = !existing || existing.score !== input.score || existing.comment !== comment;
    const threadId = await mirrorToFeedbackThread(tx, {
      existingThreadId: existing?.helpThreadId ?? null,
      courseId: course.id,
      userId: user.id,
      chapterId: null,
      body: comment,
      changed,
    });

    const row = await tx.courseScore.upsert({
      where: { courseId_userId: { courseId: course.id, userId: user.id } },
      create: {
        courseId: course.id,
        userId: user.id,
        score: input.score,
        comment,
        chaptersCompleted: enrollment.chaptersCompleted,
        helpThreadId: threadId,
      },
      update: {
        score: input.score,
        comment,
        chaptersCompleted: enrollment.chaptersCompleted,
        helpThreadId: threadId,
      },
      select: { score: true, comment: true, chaptersCompleted: true, updatedAt: true },
    });
    await seedFirstChapterPair(tx, { courseId: course.id, userId: user.id, enrollmentId: enrollment.id, score: input.score, comment });
    return row;
  });
  return toView(saved);
}

type Tx = Prisma.TransactionClient;

/**
 * Mirror a score's written reason into one help thread of kind COURSE_RATING, so the instructor sees
 * it on the Feedback page. Returns the thread id, or null when there is nothing written. A changed
 * score or reason reopens a resolved item; saving the same thing again leaves it alone.
 */
export async function mirrorToFeedbackThread(
  tx: Tx,
  input: { existingThreadId: string | null; courseId: string; userId: string; chapterId: string | null; body: string; changed: boolean },
): Promise<string | null> {
  const body = input.body.trim();
  if (input.existingThreadId) {
    const first = await tx.helpMessage.findFirst({
      where: { threadId: input.existingThreadId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (first) await tx.helpMessage.update({ where: { id: first.id }, data: { body: body || "No written comment." } });
    if (input.changed) {
      await tx.helpThread.update({
        where: { id: input.existingThreadId },
        data: { status: "OPEN", resolvedAt: null, feedbackAt: new Date() },
      });
    }
    return input.existingThreadId;
  }
  if (!body) return null;
  const thread = await tx.helpThread.create({
    data: {
      courseId: input.courseId,
      menteeId: input.userId,
      chapterId: input.chapterId,
      kind: "COURSE_RATING",
      feedbackScope: "COURSE",
      feedbackAt: new Date(),
      menteeLastReadAt: new Date(),
      messages: { create: { authorId: input.userId, body } },
    },
    select: { id: true },
  });
  return thread.id;
}

/**
 * The course score also stands for the first pair of chapters, so chapter level reports have data
 * for them. Created once; later edits of the course score do not rewrite it.
 */
async function seedFirstChapterPair(
  tx: Tx,
  input: { courseId: string; userId: string; enrollmentId: string; score: number; comment: string },
) {
  const gate = await loadCourseGate(input.courseId, input.enrollmentId, { bypassLocking: true });
  const [first, second] = gate?.orderedIds ?? [];
  if (!first || !second) return;
  await tx.chapterScore.upsert({
    where: { userId_chapterId: { userId: input.userId, chapterId: second } },
    create: {
      courseId: input.courseId,
      userId: input.userId,
      chapterId: second,
      firstChapterId: first,
      score: input.score,
      comment: input.comment,
      fromCourseScore: true,
    },
    update: {},
  });
}

/** Admin view: every course with how many learners scored it, the average and the spread. */
export async function loadCourseScoreRanking(): Promise<CourseScoreRanking> {
  const [courses, byScore, latest, enrolled, eligible] = await Promise.all([
    prisma.course.findMany({
      select: { id: true, slug: true, title: true, status: true, mentor: { select: { name: true, email: true } } },
      orderBy: { title: "asc" },
    }),
    prisma.courseScore.groupBy({ by: ["courseId", "score"], _count: { _all: true } }),
    prisma.courseScore.groupBy({ by: ["courseId"], _max: { updatedAt: true } }),
    prisma.enrollment.groupBy({ by: ["courseId"], _count: { _all: true } }),
    prisma.enrollment.groupBy({
      by: ["courseId"],
      where: { chaptersCompleted: { gte: COURSE_SCORE_AFTER_CHAPTERS } },
      _count: { _all: true },
    }),
  ]);

  const distributions = new Map<string, number[]>();
  for (const row of byScore) {
    const bins = distributions.get(row.courseId) ?? Array.from({ length: 10 }, () => 0);
    bins[row.score - 1] = (bins[row.score - 1] ?? 0) + row._count._all;
    distributions.set(row.courseId, bins);
  }
  const latestAt = new Map(latest.map((row) => [row.courseId, row._max.updatedAt]));
  const enrolledBy = new Map(enrolled.map((row) => [row.courseId, row._count._all]));
  const eligibleBy = new Map(eligible.map((row) => [row.courseId, row._count._all]));

  const rows = courses.map((course) => {
    const distribution = distributions.get(course.id) ?? Array.from({ length: 10 }, () => 0);
    const scoreCount = distribution.reduce((sum, n) => sum + n, 0);
    const total = distribution.reduce((sum, n, index) => sum + n * (index + 1), 0);
    const average = scoreCount > 0 ? total / scoreCount : null;
    return {
      courseId: course.id,
      slug: course.slug,
      title: course.title,
      status: course.status,
      instructorLabel: course.mentor.name ?? course.mentor.email,
      enrolled: enrolledBy.get(course.id) ?? 0,
      eligible: eligibleBy.get(course.id) ?? 0,
      scoreCount,
      average,
      distribution,
      latestAt: latestAt.get(course.id)?.toISOString() ?? null,
      readiness: courseReadiness(scoreCount, average),
    };
  });

  return {
    thresholds: { minScores: COURSE_READY_MIN_SCORES, minAverage: COURSE_READY_MIN_AVERAGE },
    rows,
    summary: {
      courses: rows.length,
      rated: rows.filter((row) => row.scoreCount > 0).length,
      notRated: rows.filter((row) => row.scoreCount === 0).length,
      ready: rows.filter((row) => row.readiness === "READY").length,
    },
  };
}
