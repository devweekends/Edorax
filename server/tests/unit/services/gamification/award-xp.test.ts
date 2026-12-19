import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  xpEnabled: true,
  joinLeaderboardForAward: vi.fn(),
}));

vi.mock("../../../../src/services/gamification/flags.js", () => ({
  gamificationFeatures: () => ({ xp: mocks.xpEnabled }),
}));
vi.mock("../../../../src/services/gamification/leaderboard.js", () => ({
  joinLeaderboardForAward: (...args: unknown[]) => mocks.joinLeaderboardForAward(...args),
}));

import { awardXp } from "../../../../src/services/gamification/xp.js";

function makeTx(options: {
  enrollment?: { userId: string; lifecycle: string; status: string; organizationId: string | null } | null;
  liveEnrollment?: { id: string } | null;
  inserted?: number;
} = {}) {
  return {
    user: {
      findUnique: vi.fn().mockResolvedValue({ xpBoostUntil: null, profile: { timezone: "UTC" } }),
      update: vi.fn().mockResolvedValue({}),
    },
    enrollment: {
      findUnique: vi.fn().mockResolvedValue(options.enrollment === undefined ? { userId: "u1", lifecycle: "ACTIVE", status: "IN_PROGRESS", organizationId: null } : options.enrollment),
      findFirst: vi.fn().mockResolvedValue(options.liveEnrollment === undefined ? { id: "e1" } : options.liveEnrollment),
      update: vi.fn().mockResolvedValue({}),
    },
    xpEntry: {
      count: vi.fn().mockResolvedValue(0),
      createMany: vi.fn().mockResolvedValue({ count: options.inserted ?? 1 }),
    },
  };
}

describe("awardXp eligibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.xpEnabled = true;
  });

  it.each(["MENTEE", "MENTOR", "ADMIN"] as const)("awards XP for %s with an ACTIVE enrollment", async () => {
    const tx = makeTx();
    const awarded = await awardXp(tx as never, {
      userId: "u1",
      enrollmentId: "e1",
      courseId: "c1",
      source: "chapter_completed",
      sourceKey: "chapter:ch1",
      at: new Date("2026-12-19T08:00:00.000Z"),
    });
    expect(awarded).toBe(20);
    // Does not filter on user.role
    expect(tx.user.findUnique).toHaveBeenCalledWith({
      where: { id: "u1" },
      select: { xpBoostUntil: true, profile: { select: { timezone: true } } },
    });
    expect(tx.xpEntry.createMany).toHaveBeenCalledTimes(1);
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { xpTotal: { increment: 20 } } });
    expect(tx.enrollment.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { xpTotal: { increment: 20 } } });
    expect(mocks.joinLeaderboardForAward).toHaveBeenCalledTimes(1);
  });

  it("returns 0 when enrollmentId is null and the user has no live enrollment", async () => {
    const tx = makeTx({ liveEnrollment: null });
    const awarded = await awardXp(tx as never, {
      userId: "u-unenrolled",
      enrollmentId: null,
      courseId: null,
      source: "weekly_goal_met",
      sourceKey: "weekly_goal:2026-12-14",
    });
    expect(awarded).toBe(0);
    expect(tx.enrollment.findFirst).toHaveBeenCalledWith({
      where: {
        userId: "u-unenrolled",
        status: { not: "DROPPED" },
        lifecycle: { in: ["ACTIVE", "COMPLETED"] },
      },
      select: { id: true },
    });
    expect(tx.xpEntry.createMany).not.toHaveBeenCalled();
  });

  it("awards XP when enrollmentId is null and the user has a live enrollment", async () => {
    const tx = makeTx({ liveEnrollment: { id: "e-live" } });
    const awarded = await awardXp(tx as never, {
      userId: "u-mentor",
      enrollmentId: null,
      courseId: null,
      source: "weekly_goal_met",
      sourceKey: "weekly_goal:2026-12-14",
    });
    expect(awarded).toBe(25);
    expect(tx.xpEntry.createMany).toHaveBeenCalledTimes(1);
    expect(tx.enrollment.update).not.toHaveBeenCalled();
  });

  it("returns 0 for DROPPED enrollments", async () => {
    const tx = makeTx({ enrollment: { userId: "u1", lifecycle: "ACTIVE", status: "DROPPED", organizationId: null } });
    const awarded = await awardXp(tx as never, {
      userId: "u1",
      enrollmentId: "e-dropped",
      courseId: "c1",
      source: "chapter_completed",
      sourceKey: "chapter:ch1",
    });
    expect(awarded).toBe(0);
    expect(tx.xpEntry.createMany).not.toHaveBeenCalled();
  });

  it("returns 0 when GAMIFICATION_XP is off", async () => {
    mocks.xpEnabled = false;
    const tx = makeTx();
    const awarded = await awardXp(tx as never, {
      userId: "u1",
      enrollmentId: "e1",
      courseId: "c1",
      source: "chapter_completed",
      sourceKey: "chapter:ch1",
    });
    expect(awarded).toBe(0);
    expect(tx.xpEntry.createMany).not.toHaveBeenCalled();
  });
});
