import { describe, expect, it, vi, beforeEach } from "vitest";
import { cancelPathmentEnrollment } from "../../../../../src/services/integrations/pathment/cancel-pathment-enrollment.js";
import { PathmentEnrollmentError } from "../../../../../src/services/integrations/pathment/create-pathment-enrollment.js";
import type { EnrollStatus, EnrollmentLifecycle } from "../../../../../src/generated/prisma/index.js";

const orgAuth = { organizationId: "org-1", slug: "acme" };

const baseEnrollment = {
  id: "enr-1",
  courseId: "course-1",
  userId: null as string | null,
  organizationId: "org-1" as string | null,
  lifecycle: "ACTIVE" as EnrollmentLifecycle,
  status: "IN_PROGRESS" as EnrollStatus,
  source: "PATHMENT" as "PATHMENT" | "DIRECT",
  externalMentorId: "mentor-ext-1" as string | null,
  externalAssignmentId: "assign-1" as string | null,
  learnerProfile: { email: "learner@example.com", userId: null },
  user: null,
  course: { id: "course-1", title: "Test Course" },
  percentComplete: 0,
  createdAt: new Date(),
};

function mockDb(overrides: {
  enrollment?: typeof baseEnrollment | null;
  allocation?: { id: string } | null;
  updateResult?: typeof baseEnrollment;
}) {
  const tx = {
    enrollment: {
      update: vi.fn().mockResolvedValue(
        overrides.updateResult ?? {
          ...baseEnrollment,
          lifecycle: "CANCELLED",
          status: "DROPPED",
        }
      ),
    },
    couponUsage: { findUnique: vi.fn().mockResolvedValue(null) },
    enrollmentStatusEvent: { create: vi.fn().mockResolvedValue({}) },
    organizationCouponPool: { updateMany: vi.fn() },
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  return {
    enrollment: {
      findFirst: vi.fn().mockResolvedValue(overrides.enrollment ?? null),
    },
    organizationCourse: {
      findUnique: vi.fn().mockResolvedValue(overrides.allocation ?? { id: "alloc-1" }),
    },
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    _tx: tx,
  };
}

describe("cancelPathmentEnrollment", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects org_slug mismatch", async () => {
    const db = mockDb({ enrollment: baseEnrollment });
    await expect(
      cancelPathmentEnrollment(db as never, orgAuth, {
        organizationId: "org-1",
        orgSlug: "wrong-slug",
        courseId: "course-1",
        email: "learner@example.com",
      })
    ).rejects.toMatchObject({ status: 403 });
  });

  it("cancels an active enrollment and releases a slot", async () => {
    const db = mockDb({ enrollment: baseEnrollment });
    const result = await cancelPathmentEnrollment(db as never, orgAuth, {
      organizationId: "org-1",
      orgSlug: "acme",
      courseId: "course-1",
      email: "learner@example.com",
      mentorId: "mentor-ext-1",
    });
    expect(result.cancelled).toBe(true);
    expect(result.enrollment.lifecycle).toBe("CANCELLED");
    expect(db._tx.$executeRaw).toHaveBeenCalled();
    // The status change is logged in the same transaction, with the cause.
    expect(db._tx.enrollmentStatusEvent.create).toHaveBeenCalledWith({
      data: {
        enrollmentId: "enr-1",
        courseId: "course-1",
        fromStatus: "IN_PROGRESS",
        toStatus: "DROPPED",
        reason: "ORG_CANCELLED",
      },
    });
  });

  it("detaches a reused direct enrollment without cancelling learner access", async () => {
    const directEnrollment = { ...baseEnrollment, source: "DIRECT" as const };
    const detachedEnrollment = {
      ...directEnrollment,
      organizationId: null,
      externalMentorId: null,
      externalAssignmentId: null,
    };
    const db = mockDb({
      enrollment: directEnrollment,
      updateResult: detachedEnrollment,
    });

    const result = await cancelPathmentEnrollment(db as never, orgAuth, {
      organizationId: "org-1",
      orgSlug: "acme",
      courseId: "course-1",
      email: "learner@example.com",
      externalAssignmentId: "assign-1",
    });

    expect(result).toMatchObject({
      cancelled: true,
      alreadyCancelled: false,
      enrollment: {
        lifecycle: "ACTIVE",
        status: "IN_PROGRESS",
        source: "DIRECT",
        organizationId: null,
        externalAssignmentId: null,
      },
    });
    expect(db._tx.$executeRaw).not.toHaveBeenCalled();
    expect(db._tx.enrollment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: directEnrollment.id },
        data: {
          organizationId: null,
          externalMentorId: null,
          externalAssignmentId: null,
        },
      })
    );
  });

  it("is idempotent when already cancelled", async () => {
    const db = mockDb({
      enrollment: {
        ...baseEnrollment,
        lifecycle: "CANCELLED" as const,
        status: "DROPPED" as const,
      },
    });
    const result = await cancelPathmentEnrollment(db as never, orgAuth, {
      organizationId: "org-1",
      orgSlug: "acme",
      courseId: "course-1",
      email: "learner@example.com",
    });
    expect(result.alreadyCancelled).toBe(true);
    expect(result.cancelled).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db._tx.enrollmentStatusEvent.create).not.toHaveBeenCalled();
  });

  it("returns 404 when no enrollment", async () => {
    const db = mockDb({ enrollment: null });
    await expect(
      cancelPathmentEnrollment(db as never, orgAuth, {
        organizationId: "org-1",
        orgSlug: "acme",
        courseId: "course-1",
        email: "learner@example.com",
      })
    ).rejects.toBeInstanceOf(PathmentEnrollmentError);
  });
});
