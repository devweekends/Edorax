import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  learnerTimeZone: vi.fn(),
  userFindUnique: vi.fn(),
  enrollmentFindMany: vi.fn(),
  streakFreezeDayFindMany: vi.fn(),
  dailyActivityGroupBy: vi.fn(),
  dailyActivityAggregate: vi.fn(),
  studySessionCount: vi.fn(),
  chapterProgressCount: vi.fn(),
}));

vi.mock("../../../../src/db/prisma.js", () => ({
  prisma: {
    user: { findUnique: (...args: unknown[]) => mocks.userFindUnique(...args) },
    enrollment: { findMany: (...args: unknown[]) => mocks.enrollmentFindMany(...args) },
    streakFreezeDay: { findMany: (...args: unknown[]) => mocks.streakFreezeDayFindMany(...args) },
    dailyActivity: {
      groupBy: (...args: unknown[]) => mocks.dailyActivityGroupBy(...args),
      aggregate: (...args: unknown[]) => mocks.dailyActivityAggregate(...args),
    },
    studySession: { count: (...args: unknown[]) => mocks.studySessionCount(...args) },
    chapterProgress: { count: (...args: unknown[]) => mocks.chapterProgressCount(...args) },
  },
}));
vi.mock("../../../../src/services/learner/time-zone.js", () => ({
  learnerTimeZone: (...args: unknown[]) => mocks.learnerTimeZone(...args),
}));
vi.mock("../../../../src/services/gamification/flags.js", () => ({
  gamificationFeatures: () => ({ streakFreezes: true }),
}));
vi.mock("../../../../src/services/gamification/habit.js", () => ({
  spendStreakFreezes: vi.fn(),
}));

import { loadLearnerHabit } from "../../../../src/services/progress/learner-habit.js";
import { dayKeyToDate, startOfLocalDay } from "../../../../src/shared/lib/local-date.js";

describe("loadLearnerHabit weekly goal window", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enrollmentFindMany.mockResolvedValue([{ id: "enr-1" }]);
    mocks.streakFreezeDayFindMany.mockResolvedValue([]);
    mocks.dailyActivityGroupBy.mockResolvedValue([]);
    mocks.dailyActivityAggregate.mockResolvedValue({ _sum: { activeSeconds: 0 } });
    mocks.studySessionCount.mockResolvedValue(0);
    mocks.chapterProgressCount.mockResolvedValue(0);
  });

  it("counts WEEKLY CHAPTERS with status COMPLETED from Monday start of local week", async () => {
    mocks.learnerTimeZone.mockResolvedValue("Asia/Karachi");
    mocks.userFindUnique.mockResolvedValue({
      weeklyGoalKind: "CHAPTERS",
      weeklyGoalTarget: 3,
      goalPeriod: "WEEKLY",
      weeklyGoalNote: null,
      weeklyGoalReminderEnabled: false,
      celebratedStreakMilestones: [],
      streakFreezes: 0,
    });
    mocks.chapterProgressCount.mockResolvedValue(41);

    // Saturday 2026-12-19 08:23 UTC -> local Saturday 2026-12-19 13:23 Asia/Karachi; Monday is 2026-12-14.
    const habit = await loadLearnerHabit("u1", {
      now: new Date("2026-12-19T08:23:00.000Z"),
      applyFreezes: false,
    });

    expect(mocks.enrollmentFindMany).toHaveBeenCalledWith({
      where: { userId: "u1", status: { not: "DROPPED" }, lifecycle: { in: ["ACTIVE", "COMPLETED"] } },
      select: { id: true },
    });
    expect(mocks.chapterProgressCount).toHaveBeenCalledWith({
      where: {
        enrollmentId: { in: ["enr-1"] },
        status: "COMPLETED",
        completedAt: { gte: startOfLocalDay("2026-12-14", "Asia/Karachi") },
      },
    });
    expect(habit.weeklyGoal?.progress).toBe(41);
  });

  it("queries WEEKLY MINUTES against the @db.Date Monday key in learner timezone", async () => {
    mocks.learnerTimeZone.mockResolvedValue("Asia/Karachi");
    mocks.userFindUnique.mockResolvedValue({
      weeklyGoalKind: "MINUTES",
      weeklyGoalTarget: 60,
      goalPeriod: "WEEKLY",
      weeklyGoalNote: null,
      weeklyGoalReminderEnabled: false,
      celebratedStreakMilestones: [],
      streakFreezes: 0,
    });
    mocks.dailyActivityAggregate.mockResolvedValue({ _sum: { activeSeconds: 3600 } });

    // Sunday 2026-12-20 20:00 UTC is Monday 2026-12-21 01:00 in Asia/Karachi!
    const habit = await loadLearnerHabit("u1", {
      now: new Date("2026-12-20T20:00:00.000Z"),
      applyFreezes: false,
    });

    expect(mocks.dailyActivityAggregate).toHaveBeenCalledWith({
      where: {
        enrollmentId: { in: ["enr-1"] },
        date: { gte: dayKeyToDate("2026-12-21") },
      },
      _sum: { activeSeconds: true },
    });
    expect(habit.weeklyGoal?.progress).toBe(60);
  });
});
