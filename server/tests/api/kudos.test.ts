import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { env } from "../../src/config/env.js";
import { createSession } from "../../src/services/auth/session.js";
import { awardMilestoneKudos } from "../../src/services/kudos/service.js";
import { kudosForCapstonePassed, kudosForCourseFinished, kudosForModuleOfChapter, kudosForStreak } from "../../src/services/kudos/milestones.js";
import { recomputeEnrollmentRollup } from "../../src/services/progress/compute.js";
import { createModuleVersionsFixture } from "../helpers/fixtures.js";

// Kudos: automatic on milestones (at most once per milestone per learner), one click from the
// instructor, and the learner's view with replies through the conversation.

const app = createApp();
let fx: Awaited<ReturnType<typeof createModuleVersionsFixture>>;
let mentorToken = "";
let outsiderToken = "";
const extraUserIds: string[] = [];

beforeAll(async () => {
  fx = await createModuleVersionsFixture();
  mentorToken = (await createSession(fx.mentor.id)).sessionToken;
  const outsider = await prisma.user.create({ data: { email: `outsider-kudos-${fx.tag}@test.local`, name: "Other Mentor", role: "MENTOR", emailVerified: new Date() } });
  extraUserIds.push(outsider.id);
  outsiderToken = (await createSession(outsider.id)).sessionToken;
});

afterAll(async () => {
  await prisma.kudos.deleteMany({ where: { recipientId: { in: [fx.learner.id, ...extraUserIds] } } });
  await prisma.helpThread.deleteMany({ where: { courseId: fx.course.id } });
  await prisma.notification.deleteMany({ where: { userId: { in: [fx.learner.id, fx.mentor.id] } } });
  await prisma.emailOutbox.deleteMany({ where: { userId: { in: [fx.learner.id, fx.mentor.id] } } });
  await prisma.enrollment.deleteMany({ where: { userId: { in: extraUserIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: extraUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: extraUserIds } } });
  await fx.cleanup();
});

const mentor = () => ({ Authorization: `Bearer ${mentorToken}` });
const learner = () => ({ Authorization: `Bearer ${fx.learnerToken}` });
const complete = (chapterId: string) =>
  prisma.chapterProgress.upsert({
    where: { enrollmentId_chapterId: { enrollmentId: fx.enrollment.id, chapterId } },
    create: { enrollmentId: fx.enrollment.id, chapterId, status: "COMPLETED", startedAt: new Date(), completedAt: new Date() },
    update: { status: "COMPLETED", completedAt: new Date() },
  });
const kudosCount = (milestone: string) => prisma.kudos.count({ where: { recipientId: fx.learner.id, milestone } });

async function waitFor(check: () => Promise<boolean>, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

describe("automatic kudos", () => {
  it("gives a milestone once, as a message from the course owner the learner can reply to", async () => {
    const input = { userId: fx.learner.id, milestone: "module_finished" as const, key: "manual-test", courseId: fx.course.id, enrollmentId: fx.enrollment.id, title: "Kudos! Test", body: "Well done" };
    expect(await awardMilestoneKudos(input)).toBe(true);
    expect(await awardMilestoneKudos(input)).toBe(false);
    const rows = await prisma.kudos.findMany({ where: { dedupeKey: `auto:module_finished:${fx.learner.id}:manual-test` } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "AUTO", senderId: fx.mentor.id });
    const message = await prisma.helpMessage.findUniqueOrThrow({ where: { id: rows[0]!.messageId! }, include: { thread: true } });
    expect(message).toMatchObject({ authorId: fx.mentor.id, kudos: true, automated: true, body: "Well done" });
    expect(message.thread).toMatchObject({ kind: "MESSAGE", menteeId: fx.learner.id });
    expect(await prisma.notification.count({ where: { userId: fx.learner.id, type: "kudos.milestone", dedupeKey: `kudos:${rows[0]!.id}` } })).toBe(1);
    await prisma.kudos.deleteMany({ where: { id: rows[0]!.id } });
  });

  it("gives module kudos when the chapter just finished closes its module, and not for the last module", async () => {
    await complete(fx.chapterA.id);
    expect(await kudosForModuleOfChapter(fx.enrollment.id, fx.chapterA.id)).toBe(false);
    await complete(fx.chapterB.id);
    expect(await kudosForModuleOfChapter(fx.enrollment.id, fx.chapterB.id)).toBe(true);
    expect(await kudosForModuleOfChapter(fx.enrollment.id, fx.chapterB.id)).toBe(false);
    const row = await prisma.kudos.findFirstOrThrow({ where: { recipientId: fx.learner.id, milestone: "module_finished" } });
    expect(row.title).toBe("Kudos! You finished Module 1");
    expect(row.body).toContain("Kudos, Test!");

    // Finishing the second module finishes the course, which has its own kudos instead.
    await complete(fx.basicsOne.id);
    await complete(fx.basicsTwo.id);
    expect(await kudosForModuleOfChapter(fx.enrollment.id, fx.basicsTwo.id)).toBe(false);
    expect(await kudosCount("module_finished")).toBe(1);
  });

  it("gives no course kudos for an old completion (a repair or release upgrade flipping it to completed)", async () => {
    const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    await prisma.chapterProgress.updateMany({ where: { enrollmentId: fx.enrollment.id }, data: { completedAt: old } });
    await prisma.enrollment.update({ where: { id: fx.enrollment.id }, data: { status: "COMPLETED", completedAt: old } });
    expect(await kudosForCourseFinished(fx.enrollment.id)).toBe(false);
    expect(await kudosCount("course_finished")).toBe(0);
    await prisma.chapterProgress.updateMany({ where: { enrollmentId: fx.enrollment.id }, data: { completedAt: new Date() } });
    await prisma.enrollment.update({ where: { id: fx.enrollment.id }, data: { status: "IN_PROGRESS", completedAt: null } });
  });

  it("gives course kudos once whether it comes from finishing or from the certificate", async () => {
    // Not finished yet (or a rolled back completion): no kudos.
    expect(await kudosForCourseFinished(fx.enrollment.id)).toBe(false);
    // Finishing a course now needs a valid written review (services/courses/review-gate.ts), so the learner leaves one first.
    await prisma.courseRating.upsert({
      where: { courseId_userId: { courseId: fx.course.id, userId: fx.learner.id } },
      create: { courseId: fx.course.id, userId: fx.learner.id, rating: 5, review: "Clear, practical lessons that I could apply straight away." },
      update: { rating: 5, review: "Clear, practical lessons that I could apply straight away." },
    });
    // Finishing the course through the progress rollup queues the kudos.
    await prisma.$transaction((tx) => recomputeEnrollmentRollup(tx, fx.enrollment.id));
    expect(await waitFor(async () => (await kudosCount("course_finished")) === 1)).toBe(true);
    // The certificate path calls the same milestone.
    expect(await kudosForCourseFinished(fx.enrollment.id)).toBe(false);
    expect(await kudosCount("course_finished")).toBe(1);
  });

  it("gives capstone kudos only for a passing check, once per capstone", async () => {
    const base = { blockId: fx.capstoneBlock.id, userId: fx.learner.id, enrollmentId: fx.enrollment.id, repoUrl: "https://github.com/a/b", packId: "p", packVersion: 1, status: "DONE" as const };
    const failing = await prisma.capstoneCheck.create({ data: { ...base, attempt: 1, completed: false } });
    expect(await kudosForCapstonePassed(failing.id)).toBe(false);
    const passing = await prisma.capstoneCheck.create({ data: { ...base, attempt: 2, completed: true } });
    expect(await kudosForCapstonePassed(passing.id)).toBe(true);
    const again = await prisma.capstoneCheck.create({ data: { ...base, attempt: 3, completed: true } });
    expect(await kudosForCapstonePassed(again.id)).toBe(false);
    expect(await kudosCount("capstone_passed")).toBe(1);
  });

  it("gives streak kudos for 7, 30, 100 and 365 days only, once each, with no conversation, and only for a real streak", async () => {
    expect(await kudosForStreak(fx.learner.id, 7)).toBe(false); // no study days yet
    const today = new Date();
    for (let back = 0; back < 8; back++) {
      const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - back));
      await prisma.dailyActivity.create({ data: { enrollmentId: fx.enrollment.id, date, activeSeconds: 600 } });
    }
    expect(await kudosForStreak(fx.learner.id, 3)).toBe(false);
    expect(await kudosForStreak(fx.learner.id, 30)).toBe(false); // only 8 days so far
    expect(await kudosForStreak(fx.learner.id, 7)).toBe(true);
    expect(await kudosForStreak(fx.learner.id, 7)).toBe(false);
    const streak = await prisma.kudos.findFirstOrThrow({ where: { recipientId: fx.learner.id, milestone: "streak" } });
    expect(streak).toMatchObject({ courseId: null, threadId: null, title: "Kudos! 7 days in a row" });
  });

  it("acknowledging a streak the learner never reached gives no kudos", async () => {
    const res = await request(app).post("/api/v1/learner/streak-milestones/365/acknowledge").set(learner());
    expect(res.status).toBeLessThan(300);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(await prisma.kudos.count({ where: { recipientId: fx.learner.id, milestone: "streak", title: "Kudos! 365 days in a row" } })).toBe(0);
  });

  it("can be switched off", async () => {
    const before = env.KUDOS_AUTO;
    (env as { KUDOS_AUTO: boolean }).KUDOS_AUTO = false;
    try {
      expect(await awardMilestoneKudos({ userId: fx.learner.id, milestone: "streak", key: "off-test", title: "x", body: "y" })).toBe(false);
    } finally {
      (env as { KUDOS_AUTO: boolean }).KUDOS_AUTO = before;
    }
  });
});

describe("POST /api/v1/teach/kudos", () => {
  it("gives kudos with a note, emails it, and refuses a repeat within ten minutes", async () => {
    const res = await request(app).post("/api/v1/teach/kudos").set(mentor()).send({ enrollmentIds: [fx.enrollment.id], note: "Brilliant capstone, {name}!" });
    expect(res.status).toBe(200);
    expect(res.body.data.given).toHaveLength(1);
    const kudos = await prisma.kudos.findUniqueOrThrow({ where: { id: res.body.data.given[0].kudosId } });
    expect(kudos).toMatchObject({ source: "MANUAL", senderId: fx.mentor.id, body: "Brilliant capstone, Test!", title: "Kudos from Test Mentor" });
    const message = await prisma.helpMessage.findUniqueOrThrow({ where: { id: kudos.messageId! } });
    expect(message).toMatchObject({ kudos: true, automated: false });
    expect(await prisma.notification.count({ where: { userId: fx.learner.id, type: "kudos.received" } })).toBe(1);
    expect(await prisma.emailOutbox.count({ where: { userId: fx.learner.id, type: "kudos.received" } })).toBe(1);

    const repeat = await request(app).post("/api/v1/teach/kudos").set(mentor()).send({ enrollmentIds: [fx.enrollment.id] });
    expect(repeat.body.data).toEqual({ given: [], skipped: [{ enrollmentId: fx.enrollment.id, reason: "too_soon" }], failed: [] });
  });

  it("guards who can give kudos and what they send", async () => {
    const outsider = await request(app).post("/api/v1/teach/kudos").set({ Authorization: `Bearer ${outsiderToken}` }).send({ enrollmentIds: [fx.enrollment.id] });
    expect(outsider.body.data.skipped).toEqual([{ enrollmentId: fx.enrollment.id, reason: "not_your_course" }]);
    expect((await request(app).post("/api/v1/teach/kudos").set(learner()).send({ enrollmentIds: [fx.enrollment.id] })).status).toBe(403);
    expect((await request(app).post("/api/v1/teach/kudos").set(mentor()).send({ enrollmentIds: [fx.enrollment.id], note: "x".repeat(501) })).status).toBe(400);
    expect((await request(app).post("/api/v1/teach/kudos").set(mentor()).send({ enrollmentIds: [] })).status).toBe(400);
  });
});

describe("learner kudos", () => {
  it("lists kudos newest first with a new count, marks them seen, and shows kudos in the chat", async () => {
    const res = await request(app).get("/api/v1/learner/kudos").set(learner());
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBeGreaterThanOrEqual(4);
    expect(res.body.data.unseen).toBe(res.body.data.total);
    const manual = res.body.data.items.find((item: { source: string }) => item.source === "MANUAL");
    expect(manual).toMatchObject({ senderName: "Test Mentor", course: { slug: fx.course.slug } });

    const thread = await request(app).get(`/api/v1/help/threads/${manual.threadId}`).set(learner());
    const kudosMessages = thread.body.data.messages.filter((message: { kudos?: boolean }) => message.kudos);
    expect(kudosMessages.some((message: { automated?: boolean }) => message.automated)).toBe(true);
    expect(kudosMessages.some((message: { automated?: boolean }) => !message.automated)).toBe(true);

    // Replying goes to the instructor like any reply.
    const reply = await request(app).post(`/api/v1/help/threads/${manual.threadId}/messages`).set(learner()).send({ body: "Thank you so much!" });
    expect(reply.status).toBe(201);

    expect((await request(app).post("/api/v1/learner/kudos/seen").set(learner())).body.data.unseen).toBe(0);
    expect((await request(app).get("/api/v1/learner/kudos").set(learner())).body.data.unseen).toBe(0);
  });
});

describe("review fixes", () => {
  it("automatic kudos post into a closed conversation without opening it again", async () => {
    const thread = await prisma.helpThread.findFirstOrThrow({ where: { courseId: fx.course.id, menteeId: fx.learner.id, kind: "MESSAGE" } });
    await prisma.helpThread.update({ where: { id: thread.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });
    expect(await awardMilestoneKudos({ userId: fx.learner.id, milestone: "module_finished", key: "quiet-test", courseId: fx.course.id, enrollmentId: fx.enrollment.id, title: "Quiet", body: "Quiet kudos" })).toBe(true);
    const after = await prisma.helpThread.findUniqueOrThrow({ where: { id: thread.id }, include: { messages: { orderBy: { createdAt: "desc" }, take: 1 } } });
    expect(after.status).toBe("RESOLVED");
    expect(after.messages[0]).toMatchObject({ body: "Quiet kudos", automated: true });
  });

  it("a failed milestone post releases the key so it can still be given later", async () => {
    const input = { userId: fx.learner.id, milestone: "module_finished" as const, key: "retry-test", courseId: fx.course.id, enrollmentId: fx.enrollment.id, title: "Retry", body: "Retry kudos" };
    const spy = vi.spyOn(prisma.helpMessage, "create").mockRejectedValueOnce(new Error("database hiccup"));
    try {
      await expect(awardMilestoneKudos(input)).rejects.toThrow("database hiccup");
    } finally {
      spy.mockRestore();
    }
    expect(await prisma.kudos.count({ where: { dedupeKey: `auto:module_finished:${fx.learner.id}:retry-test` } })).toBe(0);
    expect(await awardMilestoneKudos(input)).toBe(true);
  });

  it("a double click gives one kudos, and one learner failing does not stop the rest", async () => {
    const make = async (name: string) => {
      const user = await prisma.user.create({ data: { email: `${name}-kudos-${fx.tag}@test.local`, name, role: "MENTEE", emailVerified: new Date() } });
      extraUserIds.push(user.id);
      return prisma.enrollment.create({ data: { courseId: fx.course.id, userId: user.id, lifecycle: "ACTIVE", source: "DIRECT", status: "IN_PROGRESS" } });
    };
    const first = await make("Zara");
    const both = await Promise.all([
      request(app).post("/api/v1/teach/kudos").set(mentor()).send({ enrollmentIds: [first.id] }),
      request(app).post("/api/v1/teach/kudos").set(mentor()).send({ enrollmentIds: [first.id] }),
    ]);
    expect(both.flatMap((res) => res.body.data.given)).toHaveLength(1);
    expect(both.flatMap((res) => res.body.data.skipped)).toEqual([{ enrollmentId: first.id, reason: "too_soon" }]);
    expect(await prisma.kudos.count({ where: { enrollmentId: first.id } })).toBe(1);

    const [failing, fine] = [await make("Yusuf"), await make("Xena")];
    const spy = vi.spyOn(prisma.helpMessage, "create").mockRejectedValueOnce(new Error("database hiccup"));
    try {
      const res = await request(app).post("/api/v1/teach/kudos").set(mentor()).send({ enrollmentIds: [failing.id, fine.id] });
      expect(res.status).toBe(200);
      expect(res.body.data.failed).toEqual([{ enrollmentId: failing.id }]);
      expect(res.body.data.given.map((item: { enrollmentId: string }) => item.enrollmentId)).toEqual([fine.id]);
    } finally {
      spy.mockRestore();
    }
    // Nothing reached Yusuf, so no kudos row blocks a retry.
    expect(await prisma.kudos.count({ where: { enrollmentId: failing.id } })).toBe(0);
    expect((await request(app).post("/api/v1/teach/kudos").set(mentor()).send({ enrollmentIds: [failing.id] })).body.data.given).toHaveLength(1);
  });
});
