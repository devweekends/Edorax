import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { createSession } from "../../src/services/auth/session.js";
import { snoozesSinceLastScore } from "../../src/services/courses/chapter-scores.js";
import { chapterScoreSnoozeAllowed, CHAPTER_SCORE_SNOOZES_IN_A_ROW } from "../../src/shared/api/course-scores.js";
import { completeChapter, createCourseFixture } from "../helpers/fixtures.js";

// "Not now" on the quick score asked after every second chapter: the pair is not asked about again,
// the next card comes two chapters later, and a cap on skips in a row keeps scores coming in.

const app = createApp();
let fx: Awaited<ReturnType<typeof createCourseFixture>>;
let mentorToken = "";
const ids: Record<string, string> = {};
const slugs = ["chapter-c", "chapter-d", "chapter-e", "chapter-f", "chapter-g", "chapter-h"] as const;

beforeAll(async () => {
  fx = await createCourseFixture();
  const mod = await prisma.module.findFirstOrThrow({ where: { courseId: fx.course.id } });
  let order = 3;
  for (const slug of slugs) {
    const chapter = await prisma.chapter.create({
      data: { courseId: fx.course.id, moduleId: mod.id, slug, title: `Chapter ${slug.slice(-1).toUpperCase()}`, order: order++, source: "# x", publishedAt: new Date() },
    });
    ids[slug] = chapter.id;
  }
  mentorToken = (await createSession(fx.mentor.id)).sessionToken;
  // The course score covers the first pair, so the gate under test starts at chapter 5.
  await completeChapter(fx.enrollment.id, fx.chapterA.id);
  await completeChapter(fx.enrollment.id, fx.chapterB.id);
  await prisma.courseScore.create({ data: { courseId: fx.course.id, userId: fx.learner.id, score: 9, comment: "", chaptersCompleted: 2 } });
  await prisma.chapterScore.create({
    data: { courseId: fx.course.id, userId: fx.learner.id, chapterId: fx.chapterB.id, firstChapterId: fx.chapterA.id, score: 9, fromCourseScore: true },
  });
});

afterAll(async () => {
  await prisma.session.deleteMany({ where: { userId: fx.mentor.id } });
  await fx.cleanup();
});

const learner = () => ({ Authorization: `Bearer ${fx.learnerToken}` });
const read = (slug: string) => request(app).get(`/api/v1/courses/${fx.course.slug}/chapters/${slug}`).set(learner());
const snooze = (chapterId: string, headers: Record<string, string> = learner()) =>
  request(app).post(`/api/v1/courses/${fx.course.slug}/chapter-score/snooze`).set(headers).send({ chapterId });
const putChapter = (body: object) => request(app).put(`/api/v1/courses/${fx.course.slug}/chapter-score`).set(learner()).send(body);

const DAY = 24 * 60 * 60 * 1000;
/** The 24 hour quiet period after a score would hide the card, so age every score past it. */
const ageScores = () =>
  prisma.chapterScore.updateMany({ where: { userId: fx.learner.id, courseId: fx.course.id }, data: { updatedAt: new Date(Date.now() - 2 * DAY) } });

describe("the snooze cap", () => {
  it("allows skips until the cap, then not", () => {
    expect(CHAPTER_SCORE_SNOOZES_IN_A_ROW).toBe(2);
    expect(chapterScoreSnoozeAllowed(0)).toBe(true);
    expect(chapterScoreSnoozeAllowed(1)).toBe(true);
    expect(chapterScoreSnoozeAllowed(2)).toBe(false);
    expect(chapterScoreSnoozeAllowed(5)).toBe(false);
  });
});

describe("Not now on the quick chapter score", () => {
  it("offers Not now on the first card", async () => {
    await completeChapter(fx.enrollment.id, ids["chapter-c"]!);
    await completeChapter(fx.enrollment.id, ids["chapter-d"]!);
    await prisma.enrollment.update({ where: { id: fx.enrollment.id }, data: { chaptersCompleted: 4, percentComplete: 70 } });
    await ageScores();

    const fifth = await read("chapter-e");
    expect(fifth.body.data.content).toBeNull();
    expect(fifth.body.data.scoreGate).toMatchObject({ kind: "CHAPTERS", chapterId: ids["chapter-d"], canSnooze: true });
  });

  it("refuses a chapter that is not finished, not in the course, and an instructor", async () => {
    expect((await snooze(ids["chapter-e"]!)).status).toBe(403);
    expect((await snooze("nope")).status).toBe(400);
    expect((await snooze(ids["chapter-d"]!, { Authorization: `Bearer ${mentorToken}` })).status).toBe(403);
    expect(await prisma.chapterScoreSnooze.count({ where: { courseId: fx.course.id } })).toBe(0);
  });

  it("opens the next chapter after Not now, and does not ask about that pair again", async () => {
    const res = await snooze(ids["chapter-d"]!);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ snoozed: true });

    const fifth = await read("chapter-e");
    expect(fifth.body.data.scoreGate ?? null).toBeNull();
    expect(fifth.body.data.content).not.toBeNull();
  });

  it("counts a repeated press for the same pair once", async () => {
    expect((await snooze(ids["chapter-d"]!)).status).toBe(200);
    expect(await prisma.chapterScoreSnooze.count({ where: { userId: fx.learner.id, courseId: fx.course.id } })).toBe(1);
  });

  it("asks again two chapters later, and offers Not now one last time", async () => {
    await completeChapter(fx.enrollment.id, ids["chapter-e"]!);
    await completeChapter(fx.enrollment.id, ids["chapter-f"]!);
    await prisma.enrollment.update({ where: { id: fx.enrollment.id }, data: { chaptersCompleted: 6, percentComplete: 90 } });

    const seventh = await read("chapter-g");
    expect(seventh.body.data.scoreGate).toMatchObject({ kind: "CHAPTERS", chapterId: ids["chapter-f"], canSnooze: true });

    expect((await snooze(ids["chapter-f"]!)).status).toBe(200);
    expect((await read("chapter-g")).body.data.scoreGate ?? null).toBeNull();
  });

  it("refuses a third Not now in a row", async () => {
    await completeChapter(fx.enrollment.id, ids["chapter-g"]!);
    await completeChapter(fx.enrollment.id, ids["chapter-h"]!);

    const refused = await snooze(ids["chapter-h"]!);
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).toMatch(/twice/i);
    expect(await prisma.chapterScoreSnooze.count({ where: { userId: fx.learner.id, courseId: fx.course.id } })).toBe(2);
  });

  it("starts the count again after a score", async () => {
    const saved = await putChapter({ chapterId: ids["chapter-f"], score: 9 });
    expect(saved.status).toBe(200);
    expect(await snoozesSinceLastScore(fx.learner.id, fx.course.id)).toBe(0);

    // One skip is allowed again, and it counts.
    expect((await snooze(ids["chapter-h"]!)).status).toBe(200);
    expect(await snoozesSinceLastScore(fx.learner.id, fx.course.id)).toBe(1);
  });

  it("reports canSnooze false on a due card once the cap is reached", async () => {
    // Leave the snoozes for the pairs ending at D and H, drop the score and the skip for the pair
    // ending at F so that pair is due again, and age the older scores past the quiet period.
    await prisma.chapterScore.deleteMany({ where: { userId: fx.learner.id, chapterId: ids["chapter-f"]! } });
    await prisma.chapterScoreSnooze.deleteMany({ where: { userId: fx.learner.id, chapterId: ids["chapter-f"]! } });
    await ageScores();
    // The learner has not finished chapter 7 yet, so opening it is what raises the card.
    await prisma.chapterProgress.updateMany({
      where: { enrollmentId: fx.enrollment.id, chapterId: ids["chapter-g"]! },
      data: { status: "IN_PROGRESS", completedAt: null },
    });

    expect(await snoozesSinceLastScore(fx.learner.id, fx.course.id)).toBe(2);
    const seventh = await read("chapter-g");
    expect(seventh.body.data.scoreGate).toMatchObject({ kind: "CHAPTERS", chapterId: ids["chapter-f"], canSnooze: false });
  });
});
