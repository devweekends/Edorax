import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { recomputeEnrollmentRollup } from "../../src/services/progress/compute.js";
import { COURSE_REVIEW_ERROR_CODES, COURSE_REVIEW_MAX, COURSE_REVIEW_MIN } from "../../src/shared/api/course-ratings.js";
import { completeChapter, createCourseFixture } from "../helpers/fixtures.js";

// A course completes only once the learner has left a valid written review. Lessons stay open the
// whole time; only the COMPLETED status waits for the review.

const app = createApp();
let fx: Awaited<ReturnType<typeof createCourseFixture>>;

const learner = () => ({ Authorization: `Bearer ${fx.learnerToken}` });
const rating = `/api/v1/courses/`;
const GOOD_REVIEW = "Clear, practical lessons that I could apply straight away.";

const rollup = () =>
  prisma.$transaction((tx) => recomputeEnrollmentRollup(tx, fx.enrollment.id), { timeout: 30_000 });
const enrollment = () => prisma.enrollment.findUniqueOrThrow({ where: { id: fx.enrollment.id } });

async function finishAllChapters() {
  await completeChapter(fx.enrollment.id, fx.chapterA.id);
  await completeChapter(fx.enrollment.id, fx.chapterB.id);
}

beforeAll(async () => {
  fx = await createCourseFixture();
});
afterAll(async () => {
  await prisma.certificate.deleteMany({ where: { enrollmentId: fx.enrollment.id } });
  await prisma.xpEntry.deleteMany({ where: { userId: fx.learner.id, courseId: fx.course.id } });
  await prisma.courseRating.deleteMany({ where: { courseId: fx.course.id } });
  await fx.cleanup();
});
beforeEach(async () => {
  // Every test starts from the same place: all chapters done, nothing reviewed, not completed.
  // Completing a course also leaves a certificate and a one-time XP award behind; both mean
  // "completed before" to the review rule, so they must not leak into the next test.
  await prisma.certificate.deleteMany({ where: { enrollmentId: fx.enrollment.id } });
  await prisma.xpEntry.deleteMany({ where: { userId: fx.learner.id, courseId: fx.course.id } });
  await prisma.courseRating.deleteMany({ where: { courseId: fx.course.id } });
  await prisma.course.update({ where: { id: fx.course.id }, data: { status: "PUBLISHED", ratingAverage: null, ratingCount: 0 } });
  await prisma.enrollment.update({
    where: { id: fx.enrollment.id },
    data: { status: "IN_PROGRESS", percentComplete: 0, chaptersCompleted: 0, completedAt: null },
  });
  await finishAllChapters();
});

describe("completing a course without a review", () => {
  it("keeps the course IN_PROGRESS at 99% after the last chapter, and says a review is required", async () => {
    await rollup();
    expect(await enrollment()).toMatchObject({ status: "IN_PROGRESS", percentComplete: 99, chaptersCompleted: 2, completedAt: null });

    const mine = await request(app).get(`${rating}${fx.course.slug}/rating`).set(learner());
    expect(mine.status).toBe(200);
    expect(mine.body.data).toMatchObject({ rating: null, reviewRequired: true });
  });

  it("does not lock lessons or progress while the review is missing", async () => {
    await rollup();
    const chapter = await request(app).get(`${rating}${fx.course.slug}/chapters/${fx.chapterA.slug}`).set(learner());
    expect(chapter.status).toBe(200);
    expect(chapter.body.data.content).toBeTruthy();
    const overview = await request(app).get(`${rating}${fx.course.slug}/overview`).set(learner());
    expect(overview.status).toBe(200);
    expect(overview.body.data.enrollment).toMatchObject({ status: "IN_PROGRESS", chaptersCompleted: 2 });
  });

  it("does not finish the course when the rating has no written review, or only a short one", async () => {
    await rollup();
    await prisma.courseRating.create({ data: { courseId: fx.course.id, userId: fx.learner.id, rating: 5, review: "great" } });
    await rollup();
    expect(await enrollment()).toMatchObject({ status: "IN_PROGRESS", percentComplete: 99 });
  });
});

describe("PUT /courses/:courseSlug/rating at the end of the course", () => {
  beforeEach(async () => {
    await rollup();
  });

  it.each([
    ["no review", { rating: 5 }],
    ["a null review", { rating: 5, review: null }],
    ["a blank review", { rating: 5, review: "     " }],
    ["a review that is too short", { rating: 5, review: "x".repeat(COURSE_REVIEW_MIN - 1) }],
  ])("rejects %s and leaves the course unfinished", async (_label, body) => {
    const res = await request(app).put(`${rating}${fx.course.slug}/rating`).set(learner()).send(body);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(COURSE_REVIEW_ERROR_CODES.REVIEW_REQUIRED);
    expect(await enrollment()).toMatchObject({ status: "IN_PROGRESS", percentComplete: 99 });
    expect(await prisma.courseRating.count({ where: { courseId: fx.course.id } })).toBe(0);
  });

  it("rejects an invalid star rating and an over-long review", async () => {
    const stars = await request(app).put(`${rating}${fx.course.slug}/rating`).set(learner()).send({ rating: 6, review: GOOD_REVIEW });
    expect(stars.status).toBe(400);
    const zero = await request(app).put(`${rating}${fx.course.slug}/rating`).set(learner()).send({ rating: 0, review: GOOD_REVIEW });
    expect(zero.status).toBe(400);
    const long = await request(app)
      .put(`${rating}${fx.course.slug}/rating`)
      .set(learner())
      .send({ rating: 4, review: "x".repeat(COURSE_REVIEW_MAX + 1) });
    expect(long.status).toBe(400);
    expect(await enrollment()).toMatchObject({ status: "IN_PROGRESS" });
  });

  it("completes the course with a valid review and reflects it everywhere", async () => {
    const res = await request(app).put(`${rating}${fx.course.slug}/rating`).set(learner()).send({ rating: 5, review: GOOD_REVIEW });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ rating: 5, review: GOOD_REVIEW, courseCompleted: true });

    const done = await enrollment();
    expect(done).toMatchObject({ status: "COMPLETED", percentComplete: 100 });
    expect(done.completedAt).not.toBeNull();

    // The state survives a refresh or a new session: it is read from the database.
    const mine = await request(app).get(`${rating}${fx.course.slug}/rating`).set(learner());
    expect(mine.body.data).toMatchObject({ rating: { rating: 5, review: GOOD_REVIEW }, reviewRequired: false });
    const overview = await request(app).get(`${rating}${fx.course.slug}/overview`).set(learner());
    expect(overview.body.data.enrollment).toMatchObject({ status: "COMPLETED", percentComplete: 100 });

    const catalog = await request(app).get(`/api/v1/catalog/${fx.course.slug}`);
    expect(catalog.body.data).toMatchObject({ ratingAverage: 5, ratingCount: 1 });
  });

  it("keeps one review per learner for repeated and simultaneous submissions", async () => {
    const send = () => request(app).put(`${rating}${fx.course.slug}/rating`).set(learner()).send({ rating: 4, review: GOOD_REVIEW });
    const results = await Promise.all([send(), send(), send()]);
    for (const res of results) expect(res.status).toBe(200);
    expect(await prisma.courseRating.count({ where: { courseId: fx.course.id, userId: fx.learner.id } })).toBe(1);
    expect(await enrollment()).toMatchObject({ status: "COMPLETED" });
    const catalog = await request(app).get(`/api/v1/catalog/${fx.course.slug}`);
    expect(catalog.body.data).toMatchObject({ ratingCount: 1 });
  });

  it("lets a learner edit the review after completing, without reopening the course", async () => {
    await request(app).put(`${rating}${fx.course.slug}/rating`).set(learner()).send({ rating: 5, review: GOOD_REVIEW });
    const edited = await request(app).put(`${rating}${fx.course.slug}/rating`).set(learner()).send({ rating: 3, review: null });
    expect(edited.status).toBe(200);
    expect(await enrollment()).toMatchObject({ status: "COMPLETED", percentComplete: 100 });
    expect(await prisma.courseRating.count({ where: { courseId: fx.course.id } })).toBe(1);
  });

  it("refuses an unverified learner and a learner who is not enrolled", async () => {
    const unverified = await request(app)
      .put(`${rating}${fx.course.slug}/rating`)
      .set({ Authorization: `Bearer ${fx.unverifiedToken}` })
      .send({ rating: 5, review: GOOD_REVIEW });
    expect(unverified.status).toBe(403);
    await prisma.enrollment.updateMany({ where: { id: fx.enrollment.id }, data: { lifecycle: "PAYMENT_REQUIRED" } });
    const unpaid = await request(app).put(`${rating}${fx.course.slug}/rating`).set(learner()).send({ rating: 5, review: GOOD_REVIEW });
    await prisma.enrollment.updateMany({ where: { id: fx.enrollment.id }, data: { lifecycle: "ACTIVE" } });
    expect(unpaid.status).toBe(403);
    expect(await prisma.courseRating.count({ where: { courseId: fx.course.id } })).toBe(0);
  });
});

describe("courses finished before reviews were required", () => {
  it("never reopens a COMPLETED enrollment that has no review", async () => {
    await prisma.enrollment.update({
      where: { id: fx.enrollment.id },
      data: { status: "COMPLETED", percentComplete: 100, chaptersCompleted: 2, completedAt: new Date("2026-01-01") },
    });
    await rollup();
    const after = await enrollment();
    expect(after).toMatchObject({ status: "COMPLETED", percentComplete: 100 });
    expect(after.completedAt?.toISOString()).toBe("2026-01-01T00:00:00.000Z");

    const mine = await request(app).get(`${rating}${fx.course.slug}/rating`).set(learner());
    expect(mine.body.data.reviewRequired).toBe(false);
  });

  it("does not ask again when a certificate or the course XP shows it was completed before", async () => {
    await prisma.xpEntry.create({
      data: {
        userId: fx.learner.id,
        enrollmentId: fx.enrollment.id,
        courseId: fx.course.id,
        source: "course_completed",
        sourceKey: `course:${fx.course.id}`,
        amount: 100,
        dayKey: new Date(),
        weekKey: new Date(),
      },
    });
    try {
      await rollup();
      expect(await enrollment()).toMatchObject({ status: "COMPLETED", percentComplete: 100 });
    } finally {
      await prisma.xpEntry.deleteMany({ where: { userId: fx.learner.id, courseId: fx.course.id } });
    }
  });
});

describe("courses without a review system", () => {
  it("completes normally when the course is not published, because it has no review page", async () => {
    await prisma.course.update({ where: { id: fx.course.id }, data: { status: "DRAFT" } });
    await rollup();
    expect(await enrollment()).toMatchObject({ status: "COMPLETED", percentComplete: 100 });
  });

  it("completes normally for the instructor of the course", async () => {
    await prisma.course.update({ where: { id: fx.course.id }, data: { mentorId: fx.learner.id } });
    try {
      await rollup();
      expect(await enrollment()).toMatchObject({ status: "COMPLETED", percentComplete: 100 });
    } finally {
      await prisma.course.update({ where: { id: fx.course.id }, data: { mentorId: fx.mentor.id } });
    }
  });
});
