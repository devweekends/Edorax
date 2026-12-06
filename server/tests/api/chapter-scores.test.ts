import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { createSession } from "../../src/services/auth/session.js";
import { completeChapter, createCourseFixture } from "../helpers/fixtures.js";

// The score asked after every second chapter: the gate, the reason rule, the feedback mirror and the
// per course reports for admins and instructors.

const app = createApp();
let fx: Awaited<ReturnType<typeof createCourseFixture>>;
let mentorToken = "";
let adminToken = "";
let strangerToken = "";
let adminId = "";
let strangerId = "";
const ids: Record<string, string> = {};

beforeAll(async () => {
  fx = await createCourseFixture();
  const mod = await prisma.module.findFirstOrThrow({ where: { courseId: fx.course.id } });
  for (const [order, slug] of [[3, "chapter-c"], [4, "chapter-d"], [5, "chapter-e"]] as const) {
    const chapter = await prisma.chapter.create({
      data: { courseId: fx.course.id, moduleId: mod.id, slug, title: `Chapter ${slug.slice(-1).toUpperCase()}`, order, source: "# x", publishedAt: new Date() },
    });
    ids[slug] = chapter.id;
  }
  mentorToken = (await createSession(fx.mentor.id)).sessionToken;
  const admin = await prisma.user.create({ data: { email: `admin-${fx.tag}@test.local`, name: "Admin", role: "ADMIN", emailVerified: new Date() } });
  adminId = admin.id;
  adminToken = (await createSession(admin.id)).sessionToken;
  const stranger = await prisma.user.create({ data: { email: `other-${fx.tag}@test.local`, name: "Other Mentor", role: "MENTOR", emailVerified: new Date() } });
  strangerId = stranger.id;
  strangerToken = (await createSession(stranger.id)).sessionToken;
});

afterAll(async () => {
  await prisma.session.deleteMany({ where: { userId: { in: [adminId, strangerId] } } });
  await fx.cleanup();
  await prisma.user.deleteMany({ where: { id: { in: [adminId, strangerId] } } });
});

const learner = () => ({ Authorization: `Bearer ${fx.learnerToken}` });
const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const read = (slug: string) => request(app).get(`/api/v1/courses/${fx.course.slug}/chapters/${slug}`).set(learner());
const putChapter = (body: object) =>
  request(app).put(`/api/v1/courses/${fx.course.slug}/chapter-score`).set(learner()).send(body);

describe("the course score comment rule", () => {
  it("needs a few words at 8 or lower, but not at 9 or 10", async () => {
    await completeChapter(fx.enrollment.id, fx.chapterA.id);
    await completeChapter(fx.enrollment.id, fx.chapterB.id);
    await prisma.enrollment.update({ where: { id: fx.enrollment.id }, data: { chaptersCompleted: 2, percentComplete: 40 } });

    const put = (body: object) => request(app).put(`/api/v1/courses/${fx.course.slug}/score`).set(learner()).send(body);
    expect((await put({ score: 8 })).status).toBe(400);
    expect((await put({ score: 8, comment: "ok" })).status).toBe(400);
    const high = await put({ score: 9 });
    expect(high.status).toBe(200);
    expect(high.body.data).toMatchObject({ score: 9, comment: "" });
    // Nothing was written, so there is nothing for the instructor's feedback list yet.
    expect(await prisma.helpThread.count({ where: { courseId: fx.course.id, kind: "COURSE_RATING" } })).toBe(0);
  });

  it("counts the course score for the first pair of chapters", async () => {
    const seeded = await prisma.chapterScore.findUniqueOrThrow({ where: { userId_chapterId: { userId: fx.learner.id, chapterId: fx.chapterB.id } } });
    expect(seeded).toMatchObject({ score: 9, fromCourseScore: true, firstChapterId: fx.chapterA.id });
  });
});

const DAY = 24 * 60 * 60 * 1000;
/** Make every score of the learner in this course this old, so the quiet period can be tested. */
const ageScores = (ms: number) =>
  prisma.chapterScore.updateMany({ where: { userId: fx.learner.id, courseId: fx.course.id }, data: { updatedAt: new Date(Date.now() - ms) } });

describe("the chapter pair gate", () => {
  it("keeps chapters 3 and 4 open, then asks before chapter 5", async () => {
    expect((await read("chapter-c")).body.data.scoreGate ?? null).toBeNull();
    await completeChapter(fx.enrollment.id, ids["chapter-c"]!);
    expect((await read("chapter-d")).body.data.scoreGate ?? null).toBeNull();
    await completeChapter(fx.enrollment.id, ids["chapter-d"]!);
    await prisma.enrollment.update({ where: { id: fx.enrollment.id }, data: { chaptersCompleted: 4, percentComplete: 80 } });
    // Scores from earlier tests are old enough that the quick score is due again.
    await ageScores(2 * DAY);

    const fifth = await read("chapter-e");
    expect(fifth.status).toBe(200);
    expect(fifth.body.data.content).toBeNull();
    expect(fifth.body.data.scoreGate).toMatchObject({
      kind: "CHAPTERS",
      chapterId: ids["chapter-d"],
      titles: ["Chapter C", "Chapter D"],
      quiz: false,
      continueFrom: { slug: "chapter-d" },
    });
    // Finished chapters stay open.
    for (const slug of ["chapter-c", "chapter-d"]) expect((await read(slug)).body.data.content).not.toBeNull();
  });

  it("does not ask again for a day after the learner scored a chapter of the course", async () => {
    await ageScores(60 * 60 * 1000);
    const fifth = await read("chapter-e");
    expect(fifth.status).toBe(200);
    expect(fifth.body.data.scoreGate ?? null).toBeNull();
    await ageScores(2 * DAY);
    expect((await read("chapter-e")).body.data.scoreGate).toMatchObject({ kind: "CHAPTERS" });
  });

  it("refuses scores for a chapter that is not finished or not in the course", async () => {
    expect((await putChapter({ chapterId: ids["chapter-e"], score: 9 })).status).toBe(403);
    expect((await putChapter({ chapterId: "nope", score: 9 })).status).toBe(400);
  });

  it("needs a tapped reason or words at 8 or lower", async () => {
    expect((await putChapter({ chapterId: ids["chapter-d"], score: 6 })).status).toBe(400);
    expect((await putChapter({ chapterId: ids["chapter-d"], score: 6, tags: ["not_a_reason"] })).status).toBe(400);
    expect((await putChapter({ chapterId: ids["chapter-d"], score: 11, tags: ["confusing"] })).status).toBe(400);
  });

  it("saves a tapped reason, opens chapter 5 and puts the score in the instructor feedback list", async () => {
    const saved = await putChapter({ chapterId: ids["chapter-d"], score: 6, tags: ["confusing", "too_long"] });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({ score: 6, tags: ["confusing", "too_long"] });

    expect((await read("chapter-e")).body.data.content).not.toBeNull();

    const feedback = await request(app).get("/api/v1/teach/feedback").set(as(mentorToken));
    const item = feedback.body.data.items.find((entry: { chapterTitle: string | null }) => entry.chapterTitle === "Chapter D");
    expect(item).toMatchObject({ source: "rating", score: 6, status: "OPEN" });
    expect(item.message).toContain("Reasons: Confusing, Too long");
  });

  it("scores the high end with no words, and updates in place", async () => {
    const thread = await prisma.helpThread.findFirstOrThrow({ where: { courseId: fx.course.id, chapterId: ids["chapter-d"], kind: "COURSE_RATING" } });
    await request(app).post(`/api/v1/help/threads/${thread.id}/resolve`).set(as(mentorToken));
    const updated = await putChapter({ chapterId: ids["chapter-d"], score: 9 });
    expect(updated.status).toBe(200);
    expect(await prisma.chapterScore.count({ where: { userId: fx.learner.id, chapterId: ids["chapter-d"] } })).toBe(1);
    expect((await prisma.helpThread.findUniqueOrThrow({ where: { id: thread.id } })).status).toBe("OPEN");
  });
});

describe("the per course reports", () => {
  it("shows the course score, each chapter and the reasons to an instructor of the course", async () => {
    await putChapter({ chapterId: ids["chapter-d"], score: 5, tags: ["too_hard"], comment: "The second half lost me." });
    const res = await request(app).get(`/api/v1/teach/courses/${fx.course.slug}/scores`).set(as(mentorToken));
    expect(res.status).toBe(200);
    const report = res.body.data;
    expect(report.summary).toMatchObject({ count: 1, average: 9, readiness: "EARLY", enrolled: 1 });

    const byTitle = Object.fromEntries(report.chapters.map((c: { title: string }) => [c.title, c]));
    // The pair counts for both of its chapters, and the first pair carries the course score.
    expect(byTitle["Chapter D"]).toMatchObject({ count: 1, average: 5 });
    expect(byTitle["Chapter C"]).toMatchObject({ count: 1, average: 5 });
    expect(byTitle["Chapter A"]).toMatchObject({ count: 1, average: 9 });
    expect(byTitle["Chapter B"]).toMatchObject({ count: 1, average: 9 });
    expect(byTitle["Chapter E"]).toMatchObject({ count: 0, average: null });
    expect(byTitle["Chapter D"].tags).toEqual([{ key: "too_hard", label: "Too hard", count: 1 }]);

    const said = report.comments.find((c: { scope: string }) => c.scope === "chapters");
    expect(said).toMatchObject({ score: 5, comment: "The second half lost me.", tags: ["Too hard"], chapterTitles: ["Chapter C", "Chapter D"] });
    // The first pair repeats the course score and is not listed twice.
    expect(report.comments.filter((c: { scope: string }) => c.scope === "chapters")).toHaveLength(1);
  });

  it("shows the same report to an admin for any course", async () => {
    const res = await request(app).get(`/api/v1/admin/course-scores/${fx.course.id}`).set(as(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.data.course.id).toBe(fx.course.id);
    expect(res.body.data.chapters.length).toBeGreaterThanOrEqual(5);
  });

  it("is private to admins and the course's instructors", async () => {
    expect((await request(app).get(`/api/v1/teach/courses/${fx.course.slug}/scores`).set(as(strangerToken))).status).toBe(403);
    expect((await request(app).get(`/api/v1/teach/courses/${fx.course.slug}/scores`).set(learner())).status).toBe(403);
    expect((await request(app).get(`/api/v1/admin/course-scores/${fx.course.id}`).set(as(mentorToken))).status).toBe(403);
    expect((await request(app).get(`/api/v1/admin/course-scores/${fx.course.id}`).set(learner())).status).toBe(403);
    expect((await request(app).get("/api/v1/admin/course-scores/does-not-exist").set(as(adminToken))).status).toBe(404);
  });
});
