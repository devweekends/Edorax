import request from "supertest";
import { createApp } from "../../src/app.js";
import { createSession } from "../../src/services/auth/session.js";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/db/prisma.js";
import { creditBalance } from "../../src/services/gamification/credits.js";
import { activatePeriod, coveredCourse, currentPeriod, meterUsage } from "../../src/services/learning-subscription.js";
import { releaseQuestion, reserveQuestion } from "../../src/services/ai/chapter-qa/usage.js";
import { lessonProvider } from "../../src/services/ai/chapter-qa/subscription.js";
import { createCourseFixture } from "../helpers/fixtures.js";

const app = createApp();
const base = "/api/v1/subscription";

describe("learning subscription", () => {
  let fx: Awaited<ReturnType<typeof createCourseFixture>>;
  const original = env.LEARNING_SUBSCRIPTIONS_ENABLED;
  beforeEach(async () => {
    fx = await createCourseFixture();
    env.LEARNING_SUBSCRIPTIONS_ENABLED = "true";
  });
  afterEach(async () => {
    env.LEARNING_SUBSCRIPTIONS_ENABLED = original;
    await fx.cleanup();
  });
  const terms = () => ({
    userId: fx.learner.id, requestId: randomUUID(), grant: 10, days: 30, lessonCost: 2, tutorCost: 7,
  });
  const tutor = (id: string) => prisma.$transaction((tx) => meterUsage(tx, fx.learner.id, "tutor", id));

  it("serializes concurrent grants and rejects overlapping or changed terms", async () => {
    const input = terms();
    const [a, b] = await Promise.all([activatePeriod(input, fx.mentor.id), activatePeriod(input, fx.mentor.id)]);
    expect(a.id).toBe(b.id);
    expect(await creditBalance(input.userId)).toBe(10);
    await expect(activatePeriod(terms(), fx.mentor.id)).rejects.toMatchObject({ code: "ALREADY_SUBSCRIBED" });
    await expect(activatePeriod({ ...input, grant: 100 }, fx.mentor.id)).rejects.toMatchObject({ code: "TERMS_CHANGED" });
    expect(await currentPeriod(input.userId, prisma, a.endsAt)).toBeNull();
  });

  it("does not charge for a token preview, reconnect or rejected overspend", async () => {
    const { userId } = await activatePeriod(terms(), fx.mentor.id);
    expect(await meterUsage(prisma, userId, "tutor", "a", true)).toBe(true);
    expect(await creditBalance(userId)).toBe(10);
    await Promise.all([tutor("a"), tutor("a")]);
    await expect(tutor("b")).rejects.toMatchObject({ code: "INSUFFICIENT_BUILD_CREDITS" });
    expect(await creditBalance(userId)).toBe(3);
  });

  it("requires a personal key and refunds a released question exactly once", async () => {
    const { userId } = await activatePeriod(terms(), fx.mentor.id);
    await tutor("a");
    const id = await reserveQuestion({ userId, courseId: fx.course.id, chapterId: fx.chapterA.id });
    expect(await creditBalance(userId)).toBe(1);
    await expect(lessonProvider(userId, id, undefined)).rejects.toMatchObject({ code: "LESSON_KEY_REQUIRED" });
    await Promise.all([releaseQuestion(id), releaseQuestion(id)]);
    expect(await creditBalance(userId)).toBe(3);
  });

  it("limits coverage to public self-enrollments and preserves disabled behavior", async () => {
    const { userId } = await activatePeriod(terms(), fx.mentor.id);
    const row = { userId, source: "SELF", lifecycle: "PAYMENT_REQUIRED", status: "ASSIGNED" };
    const course = { status: "PUBLISHED", visibility: "PUBLIC" };
    expect(await coveredCourse(row, course)).toBe(true);
    expect(await coveredCourse(row, { ...course, visibility: "ORGANIZATION" })).toBe(false);
    expect(await coveredCourse({ ...row, status: "DROPPED" }, course)).toBe(false);
    expect(await coveredCourse({ ...row, source: "INVITE" }, course)).toBe(false);
    env.LEARNING_SUBSCRIPTIONS_ENABLED = "false";
    expect(await coveredCourse(row, course)).toBe(false);
    expect(await tutor("a")).toBe(false);
    expect(await creditBalance(userId)).toBe(10);
  });

  it("stops coverage at expiry and leaves the unpaid seat and remaining credits intact", async () => {
    const plan = await activatePeriod(terms(), fx.mentor.id);
    const seat = await prisma.enrollment.update({
      where: { id: fx.enrollment.id },
      data: { lifecycle: "PAYMENT_REQUIRED", source: "SELF", status: "ASSIGNED" },
    });
    const course = { status: "PUBLISHED", visibility: "PUBLIC" };
    expect(await coveredCourse(seat, course)).toBe(true);
    await tutor("before-expiry");
    await prisma.learningPeriod.update({
      where: { id: plan.id },
      data: { startsAt: new Date(Date.now() - 86400000), endsAt: new Date(Date.now() - 1000) },
    });
    expect(await coveredCourse(seat, course)).toBe(false);
    expect(await tutor("after-expiry")).toBe(false);
    expect(await creditBalance(plan.userId)).toBe(3);
    expect(await prisma.enrollment.findUnique({ where: { id: seat.id } })).toMatchObject({ lifecycle: "PAYMENT_REQUIRED" });
  });

  it("denies learner grants and access to another account's plan", async () => {
    const headers = { Authorization: "Bearer " + fx.learnerToken };
    await request(app).post(base + "/periods").set(headers).send(terms()).expect(403);
    await request(app).get(base + "/learners/" + fx.mentor.id).set(headers).expect(403);
    expect(await creditBalance(fx.learner.id)).toBe(0);
  });

  it("shows the same grant on both screens and rejects invalid rates and ineligible accounts", async () => {
    const admin = await prisma.user.create({
      data: { email: "plan-" + fx.tag + "@test.local", role: "ADMIN", emailVerified: new Date() },
    });
    try {
      const headers = { Authorization: "Bearer " + (await createSession(admin.id)).sessionToken };
      const input = terms();
      const path = base + "/learners/" + input.userId;
      const grant = (body: typeof input) => request(app).post(base + "/periods").set(headers).send(body);
      await grant({ ...input, lessonCost: 0 }).expect((res) => {
        expect([400, 422]).toContain(res.status);
      });
      await grant({ ...input, userId: fx.unverified.id }).expect(409);
      await grant({ ...input, userId: fx.mentor.id }).expect(409);
      await grant(input).expect(200);
      await grant(input).expect(200);
      const view = await request(app).get(path).set(headers).expect(200);
      const learner = await request(app).get(base).set("Authorization", "Bearer " + fx.learnerToken).expect(200);
      expect(learner.body.data).toMatchObject({ active: true, balance: 10, grant: 10, lessonCost: 2, tutorCost: 7 });
      const { activity, ...details } = learner.body.data;
      expect(activity).toEqual([{ createdAt: expect.any(String), label: "Period grant", amount: 10 }]);
      expect(view.body.data).toEqual({ enabled: true, ...details });
      env.LEARNING_SUBSCRIPTIONS_ENABLED = "false";
      const hidden = await request(app).get(path).set(headers).expect(200);
      expect(hidden.body.data).toEqual({ enabled: false });
      await grant(input).expect(404);
    } finally {
      await prisma.session.deleteMany({ where: { userId: admin.id } });
      await prisma.user.delete({ where: { id: admin.id } });
    }
  });
});

describe("optional interview funding", () => {
  it("requires the current price, spends once and refunds an unused attempt", async () => {
    const fx = await createCourseFixture();
    const original = {
      LEARNING_SUBSCRIPTIONS_ENABLED: env.LEARNING_SUBSCRIPTIONS_ENABLED,
      GEMINI_API_KEY: env.GEMINI_API_KEY,
      INTERVIEW_BUILD_CREDITS: env.INTERVIEW_BUILD_CREDITS,
      VOICE_LIVE_DAILY_LIMIT: env.VOICE_LIVE_DAILY_LIMIT,
    };
    try {
      env.LEARNING_SUBSCRIPTIONS_ENABLED = "true";
      env.GEMINI_API_KEY = "test-only";
      env.INTERVIEW_BUILD_CREDITS = 30;
      env.VOICE_LIVE_DAILY_LIMIT = 2;
      const userId = fx.learner.id;
      await activatePeriod({ userId, requestId: randomUUID(), days: 30, grant: 40, lessonCost: 2, tutorCost: 10 }, fx.mentor.id);
      const auth = { Authorization: "Bearer " + fx.learnerToken };
      const url = "/api/v1/interviews/attempts";
      const input = { customTopic: "React fundamentals", requestId: randomUUID() };
      const start = (creditCost?: number) => request(app).post(url).set(auth).send({ ...input, creditCost });
      await start().expect(403);
      await start(1).expect(403);
      expect(await creditBalance(userId)).toBe(40);
      const access = () => request(app).get("/api/v1/interviews/access").set(auth).expect(200);
      expect((await access()).body.data).toMatchObject({
        canStartTracks: true, keySource: "platform", creditOffer: { cost: 30, balance: 40 },
      });
      const first = await start(30).expect(200);
      const id = first.body.data.id as string;
      expect((await start(30).expect(200)).body.data.id).toBe(id);
      expect(await creditBalance(userId)).toBe(10);
      await request(app).post(url + "/" + id + "/cancel").set(auth).expect(200);
      expect(await creditBalance(userId)).toBe(40);
      input.requestId = randomUUID();
      const next = await start(30).expect(200);
      const answered = next.body.data.id as string;
      await prisma.aiInterviewSession.update({ where: { id: answered }, data: { turnCount: 1 } });
      await request(app).post(url + "/" + answered + "/cancel").set(auth).expect(200);
      expect(await creditBalance(userId)).toBe(10);
      expect((await access()).body.data).toMatchObject({
        canStartTracks: false, keySource: "none", creditOffer: { cost: 30, balance: 10 },
      });
      input.requestId = randomUUID();
      await start(30).expect(429);
      env.VOICE_LIVE_DAILY_LIMIT = 10;
      await start(30).expect(402);
      expect(await prisma.aiInterviewSession.count({ where: { userId, status: "ACTIVE" } })).toBe(0);
      expect(await creditBalance(userId)).toBe(10);
    } finally {
      Object.assign(env, original);
      await prisma.platformAiCall.deleteMany({ where: { userId: fx.learner.id } });
      await fx.cleanup();
    }
  });
});
