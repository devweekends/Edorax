import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { createSession } from "../../src/services/auth/session.js";
import { createCourseFixture } from "../helpers/fixtures.js";

// GET /api/v1/admin/course-analytics: access control, and that every figure matches the rows in the
// database. The fixture course has one in-progress enrollment; the test adds one day of study time
// and two reviews (5 and 2 stars, both with text), then checks the counts, filters and empty states.

const app = createApp();
let fx: Awaited<ReturnType<typeof createCourseFixture>>;
let adminId = "";
let adminToken = "";
let reviewerId = "";

const today = new Date().toISOString().slice(0, 10);
const admin = () => ({ Authorization: `Bearer ${adminToken}` });
const learner = () => ({ Authorization: `Bearer ${fx.learnerToken}` });
const analytics = (query: string) => request(app).get(`/api/v1/admin/course-analytics?${query}`);

beforeAll(async () => {
  fx = await createCourseFixture();
  const adminUser = await prisma.user.create({
    data: { email: `analytics-admin-${fx.tag}@test.local`, name: "Analytics Admin", role: "ADMIN", emailVerified: new Date() },
  });
  adminId = adminUser.id;
  adminToken = (await createSession(adminUser.id)).sessionToken;

  const reviewer = await prisma.user.create({
    data: { email: `analytics-reviewer-${fx.tag}@test.local`, name: "Second Reviewer", role: "MENTEE", emailVerified: new Date() },
  });
  reviewerId = reviewer.id;

  await prisma.dailyActivity.create({
    data: { enrollmentId: fx.enrollment.id, date: new Date(`${today}T00:00:00.000Z`), activeSeconds: 600 },
  });
  await prisma.courseRating.createMany({
    data: [
      {
        courseId: fx.course.id,
        userId: fx.learner.id,
        rating: 5,
        review: "Clear and practical lessons",
        tags: ["clear_teaching", "great_projects"],
      },
      {
        courseId: fx.course.id,
        userId: reviewer.id,
        rating: 2,
        review: "Too fast and confusing",
        tags: ["confusing", "too_long"],
      },
    ],
  });
  await prisma.enrollmentStatusEvent.create({
    data: {
      enrollmentId: fx.enrollment.id,
      courseId: fx.course.id,
      fromStatus: "IN_PROGRESS",
      toStatus: "DROPPED",
      reason: "ORG_CANCELLED",
    },
  });
});

afterAll(async () => {
  await fx.cleanup();
  await prisma.session.deleteMany({ where: { userId: adminId } });
  await prisma.user.deleteMany({ where: { id: { in: [adminId, reviewerId] } } });
});

describe("access", () => {
  it("rejects a request with no session", async () => {
    expect((await analytics("range=30")).status).toBe(401);
  });

  it("rejects a learner", async () => {
    expect((await analytics("range=30").set(learner())).status).toBe(403);
  });
});

describe("figures match the database", () => {
  it("counts enrollments, study time and reviews for one course", async () => {
    const res = await analytics(`range=30&courseId=${fx.course.id}`).set(admin());
    expect(res.status).toBe(200);
    const view = res.body.data;

    const enrollments = await prisma.enrollment.count({ where: { courseId: fx.course.id } });
    expect(view.summary.totalCourses).toBe(1);
    expect(view.summary.enrollments).toBe(enrollments);
    expect(view.summary.inProgress).toBe(1);
    expect(view.summary.completions).toBe(0);
    expect(view.summary.completionRate).toBe(0);
    expect(view.summary.enrolledLearners).toBe(1);
    expect(view.summary.activeLearners).toBe(1);
    expect(view.summary.studySeconds).toBe(600);
    expect(view.summary.averageStudySecondsPerLearner).toBe(600);

    expect(view.courses).toHaveLength(1);
    expect(view.courses[0]).toMatchObject({
      id: fx.course.id,
      enrollments: 1,
      reviewCount: 2,
      ratingAverage: 3.5,
      writtenReviewCount: 2,
    });

    const studyInTrend = view.trend.reduce((sum: number, point: { studySeconds: number }) => sum + point.studySeconds, 0);
    expect(studyInTrend).toBe(600);
    expect(view.trend.find((point: { date: string }) => point.date === today)).toMatchObject({ enrollments: 1, activeLearners: 1 });
  });

  it("builds the rating distribution and lists from the reviews", async () => {
    const res = await analytics(`range=30&courseId=${fx.course.id}`).set(admin());
    const { ratings } = res.body.data;
    const reviewsInDb = await prisma.courseRating.count({ where: { courseId: fx.course.id } });
    expect(ratings.totalReviews).toBe(reviewsInDb);
    expect(ratings.average).toBe(3.5);
    expect(ratings.distribution).toEqual([
      { stars: 5, count: 1 },
      { stars: 4, count: 0 },
      { stars: 3, count: 0 },
      { stars: 2, count: 1 },
      { stars: 1, count: 0 },
    ]);
    expect(ratings.highestRated[0]).toMatchObject({ id: fx.course.id, average: 3.5, count: 2 });
    expect(ratings.positiveReviewCount).toBe(1);
    expect(ratings.negativeReviewCount).toBe(1);
    expect(ratings.taggedReviews).toBe(2);
    expect(ratings.positiveTags).toEqual([
      { key: "clear_teaching", label: "Clear teaching", count: 1 },
      { key: "great_projects", label: "Great projects", count: 1 },
    ]);
    expect(ratings.negativeTags).toEqual([
      { key: "confusing", label: "Confusing", count: 1 },
      { key: "too_long", label: "Too long", count: 1 },
    ]);
  });

  it("dates dropouts from the status history and names the cause", async () => {
    const res = await analytics(`range=30&courseId=${fx.course.id}`).set(admin());
    const { dropouts, trend } = res.body.data;
    const eventsInDb = await prisma.enrollmentStatusEvent.count({ where: { courseId: fx.course.id, toStatus: "DROPPED" } });
    expect(dropouts.total).toBe(eventsInDb);
    expect(dropouts.reasons).toEqual([{ reason: "ORG_CANCELLED", label: "Cancelled by the organization", count: 1 }]);
    expect(typeof dropouts.trackedSince).toBe("string");
    const dropoutsInTrend = trend.reduce((sum: number, point: { dropouts: number }) => sum + point.dropouts, 0);
    expect(dropoutsInTrend).toBe(1);
  });

  it("only lists tracking gaps that still exist", async () => {
    const res = await analytics(`range=30&courseId=${fx.course.id}`).set(admin());
    const keys = res.body.data.missingTracking.map((item: { key: string }) => item.key);
    // This course has reviews with reasons tapped, so themes are no longer missing.
    expect(keys).not.toContain("review-themes");
  });
});

describe("filters and empty states", () => {
  it("returns zeros and nulls for a window with no activity", async () => {
    const res = await analytics(`from=2020-01-01&to=2020-01-31&courseId=${fx.course.id}`).set(admin());
    expect(res.status).toBe(200);
    const view = res.body.data;
    expect(view.window).toMatchObject({ from: "2020-01-01", to: "2020-01-31", days: 31, bucket: "day" });
    expect(view.summary.enrollments).toBe(0);
    expect(view.summary.completionRate).toBeNull();
    expect(view.summary.averageProgress).toBeNull();
    expect(view.summary.studySeconds).toBe(0);
    expect(view.ratings.totalReviews).toBe(0);
    expect(view.ratings.average).toBeNull();
    expect(view.ratings.taggedReviews).toBe(0);
    expect(view.dropouts.total).toBe(0);
    expect(view.dropouts.reasons).toEqual([]);
    expect(view.courses[0].ratingAverage).toBeNull();
  });

  it("applies the category filter", async () => {
    const mismatch = await analytics(`range=30&courseId=${fx.course.id}&category=SOFT_SKILLS`).set(admin());
    expect(mismatch.status).toBe(404);
    const match = await analytics(`range=30&category=${fx.course.category}`).set(admin());
    expect(match.status).toBe(200);
    expect(match.body.data.courses.some((row: { id: string }) => row.id === fx.course.id)).toBe(true);
  });

  it("rejects bad windows", async () => {
    expect((await analytics("from=2026-11-01").set(admin())).status).toBe(400);
    expect((await analytics("from=2026-11-10&to=2026-11-01").set(admin())).status).toBe(400);
    expect((await analytics("from=2024-01-01&to=2026-12-01").set(admin())).status).toBe(400);
    expect((await analytics("range=5").set(admin())).status).toBe(400);
  });
});
