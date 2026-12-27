import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildMenteeDashboardViewModel } from "../../../src/services/learner/dashboard-model.js";
import type { DashboardEnrollmentInput } from "../../../src/services/learner/dashboard-model.js";

const {
  courseFindUnique,
  enrollmentFindUnique,
  enrollmentUpdate,
  studySessionUpdateMany,
  prismaMock,
} = vi.hoisted(() => {
  const courseFindUnique = vi.fn();
  const enrollmentFindUnique = vi.fn();
  const enrollmentUpdate = vi.fn();
  const studySessionUpdateMany = vi.fn();
  const prismaMock = {
    course: { findUnique: courseFindUnique },
    enrollment: { findUnique: enrollmentFindUnique, update: enrollmentUpdate },
    studySession: { updateMany: studySessionUpdateMany },
    $transaction: vi.fn(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock)),
  };
  return {
    courseFindUnique,
    enrollmentFindUnique,
    enrollmentUpdate,
    studySessionUpdateMany,
    prismaMock,
  };
});

vi.mock("../../../src/db/prisma.js", () => ({ prisma: prismaMock }));

const { canLearnerArchiveEnrollment, archiveCourse, unarchiveCourse } = await import(
  "../../../src/services/enrollment/archive-course.js"
);

const learner = { id: "user-1", email: "learner@example.com" } as never;

beforeEach(() => {
  courseFindUnique.mockReset();
  enrollmentFindUnique.mockReset();
  enrollmentUpdate.mockReset();
  studySessionUpdateMany.mockReset();
  prismaMock.$transaction.mockClear();
});

describe("canLearnerArchiveEnrollment", () => {
  it("allows archiving active or completed self-enrollments and blocks instructor, org, Pathment, dropped, and unpaid rows", () => {
    expect(
      canLearnerArchiveEnrollment(
        "user-1",
        { mentorId: "mentor-1", organizationId: null },
        { status: "IN_PROGRESS", lifecycle: "ACTIVE", organizationId: null, source: "SELF" }
      )
    ).toBe(true);

    expect(
      canLearnerArchiveEnrollment(
        "user-1",
        { mentorId: "mentor-1", organizationId: null },
        { status: "COMPLETED", lifecycle: "COMPLETED", organizationId: null, source: "DIRECT" }
      )
    ).toBe(true);

    expect(
      canLearnerArchiveEnrollment(
        "mentor-1",
        { mentorId: "mentor-1", organizationId: null },
        { status: "IN_PROGRESS", lifecycle: "ACTIVE", organizationId: null, source: "SELF" }
      )
    ).toBe(false);

    expect(
      canLearnerArchiveEnrollment(
        "user-1",
        { mentorId: "mentor-1", organizationId: null },
        { status: "IN_PROGRESS", lifecycle: "ACTIVE", organizationId: "org-1", source: "ORGANIZATION" }
      )
    ).toBe(false);

    expect(
      canLearnerArchiveEnrollment(
        "user-1",
        { mentorId: "mentor-1", organizationId: null },
        { status: "IN_PROGRESS", lifecycle: "ACTIVE", organizationId: null, source: "PATHMENT" }
      )
    ).toBe(false);

    expect(
      canLearnerArchiveEnrollment(
        "user-1",
        { mentorId: "mentor-1", organizationId: null },
        { status: "DROPPED", lifecycle: "CANCELLED", organizationId: null, source: "SELF" }
      )
    ).toBe(false);

    expect(
      canLearnerArchiveEnrollment(
        "user-1",
        { mentorId: "mentor-1", organizationId: null },
        { status: "ASSIGNED", lifecycle: "PAYMENT_REQUIRED", organizationId: null, source: "SELF" }
      )
    ).toBe(false);
  });
});

describe("archiveCourse and unarchiveCourse", () => {
  it("sets archivedAt and closes open study sessions without modifying status or lifecycle", async () => {
    courseFindUnique.mockResolvedValueOnce({ id: "c1", slug: "retries", mentorId: "mentor-1", organizationId: null });
    enrollmentFindUnique.mockResolvedValueOnce({
      id: "e1",
      status: "IN_PROGRESS",
      lifecycle: "ACTIVE",
      organizationId: null,
      source: "SELF",
      archivedAt: null,
    });
    studySessionUpdateMany.mockResolvedValueOnce({ count: 1 });
    enrollmentUpdate.mockResolvedValueOnce({ id: "e1" });

    const res = await archiveCourse("retries", learner);
    expect(res.courseSlug).toBe("retries");
    expect(res.archived).toBe(true);
    expect(typeof res.archivedAt).toBe("string");

    expect(studySessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { enrollmentId: "e1", status: { in: ["RUNNING", "PAUSED"] } },
        data: expect.objectContaining({ status: "ENDED" }),
      })
    );
    expect(enrollmentUpdate).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { archivedAt: expect.any(Date) },
    });
  });

  it("is idempotent when archiving an already-archived course", async () => {
    const existing = new Date("2026-12-10T10:00:00.000Z");
    courseFindUnique.mockResolvedValueOnce({ id: "c1", slug: "retries", mentorId: "mentor-1", organizationId: null });
    enrollmentFindUnique.mockResolvedValueOnce({
      id: "e1",
      status: "IN_PROGRESS",
      lifecycle: "ACTIVE",
      organizationId: null,
      source: "SELF",
      archivedAt: existing,
    });

    const res = await archiveCourse("retries", learner);
    expect(res).toEqual({ courseSlug: "retries", archived: true, archivedAt: existing.toISOString() });
    expect(enrollmentUpdate).not.toHaveBeenCalled();
  });

  it("rejects instructor, organization, and non-enrolled callers on archive", async () => {
    courseFindUnique.mockResolvedValueOnce({ id: "c1", slug: "retries", mentorId: "user-1", organizationId: null });
    await expect(archiveCourse("retries", learner)).rejects.toMatchObject({ code: "OWN_COURSE" });

    courseFindUnique.mockResolvedValueOnce({ id: "c1", slug: "retries", mentorId: "mentor-1", organizationId: null });
    enrollmentFindUnique.mockResolvedValueOnce({
      id: "e1",
      status: "IN_PROGRESS",
      lifecycle: "ACTIVE",
      organizationId: "org-1",
      source: "ORGANIZATION",
      archivedAt: null,
    });
    await expect(archiveCourse("retries", learner)).rejects.toMatchObject({ code: "ORGANIZATION_ENROLLMENT" });

    courseFindUnique.mockResolvedValueOnce({ id: "c1", slug: "retries", mentorId: "mentor-1", organizationId: null });
    enrollmentFindUnique.mockResolvedValueOnce(null);
    await expect(archiveCourse("retries", learner)).rejects.toMatchObject({ code: "NOT_ENROLLED" });
  });

  it("restores an archived course via unarchiveCourse and is idempotent when already active", async () => {
    courseFindUnique.mockResolvedValueOnce({ id: "c1", slug: "retries" });
    enrollmentFindUnique.mockResolvedValueOnce({
      id: "e1",
      status: "IN_PROGRESS",
      lifecycle: "ACTIVE",
      archivedAt: new Date("2026-12-10T10:00:00.000Z"),
    });
    enrollmentUpdate.mockResolvedValueOnce({ id: "e1", archivedAt: null });

    const restored = await unarchiveCourse("retries", learner);
    expect(restored).toEqual({ courseSlug: "retries", archived: false, archivedAt: null });
    expect(enrollmentUpdate).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { archivedAt: null },
    });

    courseFindUnique.mockResolvedValueOnce({ id: "c1", slug: "retries" });
    enrollmentFindUnique.mockResolvedValueOnce({
      id: "e1",
      status: "IN_PROGRESS",
      lifecycle: "ACTIVE",
      archivedAt: null,
    });
    const noop = await unarchiveCourse("retries", learner);
    expect(noop).toEqual({ courseSlug: "retries", archived: false, archivedAt: null });
    expect(enrollmentUpdate).toHaveBeenCalledTimes(1);

    courseFindUnique.mockResolvedValueOnce({ id: "c1", slug: "retries" });
    enrollmentFindUnique.mockResolvedValueOnce({
      id: "e1",
      status: "DROPPED",
      lifecycle: "CANCELLED",
      archivedAt: null,
    });
    await expect(unarchiveCourse("retries", learner)).rejects.toMatchObject({ code: "NOT_ENROLLED" });
  });
});

describe("buildMenteeDashboardViewModel archiving", () => {
  const now = new Date("2026-12-12T08:00:00.000Z");
  const week = Array.from({ length: 7 }, (_, i) => ({
    day: `2026-12-${String(6 + i).padStart(2, "0")}`,
    seconds: 0,
  }));

  function makeEnrollment(overrides: Partial<DashboardEnrollmentInput> = {}): DashboardEnrollmentInput {
    const id = overrides.id ?? "e-active";
    return {
      id,
      lifecycle: "ACTIVE",
      status: "IN_PROGRESS",
      source: "SELF",
      organizationId: null,
      percentComplete: 50,
      chaptersCompleted: 1,
      totalScore: 0,
      maxScore: 0,
      pendingReviews: 0,
      lastActiveAt: now,
      startedAt: now,
      completedAt: null,
      archivedAt: null,
      createdAt: now,
      course: {
        id: `course-${id}`,
        slug: `course-${id}`,
        title: `Course ${id}`,
        coverUrl: null,
        mentorId: "mentor-1",
        sequential: false,
        modules: [
          {
            id: `m-${id}`,
            order: 1,
            title: "Module 1",
            chapters: [
              { id: `ch-${id}`, slug: "ch-1", title: "Chapter 1", order: 1, blocks: [] },
            ],
          },
        ],
      },
      chapterProgress: [
        {
          chapterId: `ch-${id}`,
          status: "IN_PROGRESS",
          blocksCompleted: 0,
          blocksTotal: 0,
          timeSpentSeconds: 60,
          startedAt: now,
          completedAt: null,
        },
      ],
      ...overrides,
    };
  }

  it("places archived enrollments in archivedCourses newest-first and keeps them out of courses, primaryCourse, actions, and counts while preserving firstRunEligible", () => {
    const active = makeEnrollment({ id: "active-1" });
    const archivedOlder = makeEnrollment({
      id: "arch-old",
      archivedAt: new Date("2026-12-01T10:00:00.000Z"),
    });
    const archivedNewer = makeEnrollment({
      id: "arch-new",
      archivedAt: new Date("2026-12-11T10:00:00.000Z"),
    });

    const model = buildMenteeDashboardViewModel({
      learnerId: "user-1",
      firstRunAt: null,
      learnerName: "Learner",
      enrollments: [active, archivedOlder, archivedNewer],
      responses: [],
      helpThreads: [],
      sessions: [],
      week,
      todayKey: "2026-12-12",
    });

    expect(model.courses.map((c) => c.id)).toEqual(["active-1"]);
    expect(model.archivedCourses?.map((c) => c.id)).toEqual(["arch-new", "arch-old"]);
    expect(model.primaryCourse?.id).toBe("active-1");
    expect(model.overview.assignedCourses).toBe(1);
    expect(model.actions.some((a) => a.id.includes("arch-"))).toBe(false);
    expect(model.firstRun.show).toBe(false);

    // Even if every course is archived after starting one, first-run onboarding stays suppressed.
    const onlyArchived = buildMenteeDashboardViewModel({
      learnerId: "user-1",
      firstRunAt: null,
      learnerName: "Learner",
      enrollments: [archivedOlder],
      responses: [],
      helpThreads: [],
      sessions: [],
      week,
      todayKey: "2026-12-12",
    });
    expect(onlyArchived.courses).toEqual([]);
    expect(onlyArchived.archivedCourses?.map((c) => c.id)).toEqual(["arch-old"]);
    expect(onlyArchived.primaryCourse).toBeNull();
    expect(onlyArchived.firstRun.show).toBe(false);
  });
});
