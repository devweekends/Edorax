import type {
  CompanyOrgDashboardView,
  CompanyOverdueEmployee,
  CompanySeatPoolRow,
  CompanyTeamHealthCard,
} from "../../shared/api/org-company-dashboard.js";
import type { SessionUser } from "../../types/auth.js";
import { prisma } from "../../db/prisma.js";
import { ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { CONFIRMED_ENROLLMENT_WHERE, isEnrollmentCompleted } from "../enrollment/lifecycle.js";
import { requireOrganizationAdmin } from "./members.js";

const ACTIVE_WINDOW_DAYS = 7;
const STUDY_WINDOW_DAYS = 30;
const MAX_OVERDUE_ROWS = 25;

function utcDaysAgo(now: Date, days: number): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days));
}

function toPercent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.min(100, Math.round((part / whole) * 100));
}

export async function loadCompanyOrgDashboard(
  user: SessionUser,
  organizationId: string,
  now = new Date(),
): Promise<CompanyOrgDashboardView> {
  await requireOrganizationAdmin(user, organizationId);

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, type: true },
  });
  if (!org) throw new NotFoundError("Organization not found.");
  if (org.type !== "COMPANY") {
    throw new ForbiddenError(
      "The corporate training dashboard is only available for company organizations.",
      "ORGANIZATION_TYPE_NOT_ALLOWED",
    );
  }

  const [classes, seatPools, seatAssignments] = await Promise.all([
    prisma.teachingClass.findMany({
      where: { organizationId, archivedAt: null },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        teacher: { select: { name: true, email: true } },
        members: {
          select: {
            userId: true,
            user: { select: { name: true, email: true } },
          },
        },
        courses: {
          orderBy: { order: "asc" },
          select: {
            dueAt: true,
            course: {
              select: {
                id: true,
                title: true,
                modules: {
                  where: { archivedAt: null },
                  select: {
                    id: true,
                    chapters: {
                      where: { archivedAt: null, publishedAt: { not: null } },
                      select: { id: true },
                    },
                  },
                },
              },
            },
          },
        },
        dueDates: {
          orderBy: { dueAt: "asc" },
          select: {
            moduleId: true,
            dueAt: true,
            module: { select: { courseId: true } },
          },
        },
      },
    }),
    prisma.organizationSeatPool.findMany({
      where: { organizationId },
      orderBy: { course: { title: "asc" } },
      select: {
        courseId: true,
        seats: true,
        course: { select: { id: true, title: true } },
      },
    }),
    prisma.organizationSeatAssignment.groupBy({
      by: ["courseId"],
      where: { organizationId, userId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  // Each person's seat is its own row; class rows only mark classes whose learners take seats.
  const assignedByCourse = new Map(seatAssignments.map((row) => [row.courseId, row._count._all]));

  const pools: CompanySeatPoolRow[] = seatPools.map((pool) => {
    const assigned = assignedByCourse.get(pool.courseId) ?? 0;
    const remaining = Math.max(0, pool.seats - assigned);
    return {
      courseId: pool.course.id,
      courseTitle: pool.course.title,
      totalSeats: pool.seats,
      assignedSeats: assigned,
      remainingSeats: remaining,
      utilizationPercent: toPercent(assigned, pool.seats),
    };
  });

  const totalSeats = pools.reduce((sum, pool) => sum + pool.totalSeats, 0);
  const assignedSeats = pools.reduce((sum, pool) => sum + pool.assignedSeats, 0);
  const remainingSeats = Math.max(0, totalSeats - assignedSeats);

  // Gather distinct assigned employees and courses across active teams.
  const assignedEmployeeIds = new Set<string>();
  const assignedCourseIds = new Set<string>();
  const uniqueAssignmentPairs = new Set<string>();

  for (const team of classes) {
    for (const member of team.members) assignedEmployeeIds.add(member.userId);
    for (const { course } of team.courses) assignedCourseIds.add(course.id);
    for (const member of team.members) {
      for (const { course } of team.courses) {
        uniqueAssignmentPairs.add(`${member.userId}:${course.id}`);
      }
    }
  }

  const employeeIdList = [...assignedEmployeeIds];
  const courseIdList = [...assignedCourseIds];

  const candidates =
    employeeIdList.length && courseIdList.length
      ? await prisma.enrollment.findMany({
          where: {
            userId: { in: employeeIdList },
            courseId: { in: courseIdList },
            ...CONFIRMED_ENROLLMENT_WHERE,
          },
          select: {
            id: true,
            userId: true,
            courseId: true,
            lifecycle: true,
            status: true,
            completedAt: true,
            percentComplete: true,
            totalScore: true,
            maxScore: true,
            lastActiveAt: true,
            chapterProgress: {
              select: { chapterId: true, status: true },
            },
          },
        })
      : [];

  // The two IN clauses also match courses assigned only to other teams.
  const enrollments = candidates.filter(
    (row) => row.userId && uniqueAssignmentPairs.has(`${row.userId}:${row.courseId}`),
  );
  const enrollmentIds = enrollments.map((row) => row.id);
  // DailyActivity uses UTC calendar dates. Today counts as day one.
  const today = utcDaysAgo(now, 0);
  const studyStart = utcDaysAgo(now, STUDY_WINDOW_DAYS - 1);
  const activeStart = utcDaysAgo(now, ACTIVE_WINDOW_DAYS - 1);

  const [studyAggregate, recentDailyActivities] = enrollmentIds.length
    ? await Promise.all([
        prisma.dailyActivity.aggregate({
          where: { enrollmentId: { in: enrollmentIds }, date: { gte: studyStart, lte: today } },
          _sum: { activeSeconds: true },
        }),
        prisma.dailyActivity.findMany({
          where: { enrollmentId: { in: enrollmentIds }, date: { gte: activeStart, lte: today }, activeSeconds: { gt: 0 } },
          select: { enrollment: { select: { userId: true } } },
        }),
      ])
    : [{ _sum: { activeSeconds: 0 } }, []];

  const enrollmentByKey = new Map<string, (typeof enrollments)[number]>();
  const completedChaptersByEnrollment = new Map<string, Set<string>>();
  const activeEmployeeIds7d = new Set<string>();

  let totalScoreSum = 0;
  let totalMaxScoreSum = 0;

  for (const enrollment of enrollments) {
    if (!enrollment.userId) continue;
    enrollmentByKey.set(`${enrollment.userId}:${enrollment.courseId}`, enrollment);
    const done = new Set<string>();
    for (const cp of enrollment.chapterProgress) {
      if (cp.status === "COMPLETED") done.add(cp.chapterId);
    }
    completedChaptersByEnrollment.set(enrollment.id, done);

    if (enrollment.lastActiveAt && enrollment.lastActiveAt >= activeStart && enrollment.lastActiveAt <= now) {
      activeEmployeeIds7d.add(enrollment.userId);
    }
    if (enrollment.maxScore > 0) {
      totalScoreSum += enrollment.totalScore;
      totalMaxScoreSum += enrollment.maxScore;
    }
  }

  for (const row of recentDailyActivities) {
    if (row.enrollment.userId) activeEmployeeIds7d.add(row.enrollment.userId);
  }

  // Compute overall completion across unique (employee, course) assignments.
  let overallProgressSum = 0;
  for (const pairKey of uniqueAssignmentPairs) {
    overallProgressSum += enrollmentByKey.get(pairKey)?.percentComplete ?? 0;
  }
  const overallCompletionPercent = uniqueAssignmentPairs.size
    ? Math.round(overallProgressSum / uniqueAssignmentPairs.size)
    : 0;

  // Compute team health cards and overdue compliance entries.
  const globalOverdueUserIds = new Set<string>();
  const overdueEmployees: CompanyOverdueEmployee[] = [];
  const teams: CompanyTeamHealthCard[] = [];

  for (const team of classes) {
    const teamOverdueUserIds = new Set<string>();
    let teamProgressSum = 0;
    let teamPairCount = 0;

    // Map courseId -> past-due modules with their required chapterIds.
    const moduleChaptersByCourse = new Map<string, Map<string, string[]>>();
    for (const { course } of team.courses) {
      const modMap = new Map<string, string[]>();
      for (const mod of course.modules) {
        modMap.set(
          mod.id,
          mod.chapters.map((ch) => ch.id),
        );
      }
      moduleChaptersByCourse.set(course.id, modMap);
    }

    const pastDueModulesByCourse = new Map<string, string[]>();
    let nextDueAt: Date | null = null;
    for (const due of team.dueDates) {
      const courseId = due.module.courseId;
      if (!moduleChaptersByCourse.has(courseId)) continue;
      if (due.dueAt < now) {
        const list = pastDueModulesByCourse.get(courseId) ?? [];
        list.push(due.moduleId);
        pastDueModulesByCourse.set(courseId, list);
      } else if (nextDueAt === null || due.dueAt < nextDueAt) {
        nextDueAt = due.dueAt;
      }
    }

    for (const { dueAt } of team.courses) {
      if (dueAt && dueAt >= now && (nextDueAt === null || dueAt < nextDueAt)) nextDueAt = dueAt;
    }

    for (const member of team.members) {
      for (const { course, dueAt } of team.courses) {
        const enrollment = enrollmentByKey.get(`${member.userId}:${course.id}`);
        const percentComplete = enrollment?.percentComplete ?? 0;
        teamProgressSum += percentComplete;
        teamPairCount += 1;

        const pastDueModules = pastDueModulesByCourse.get(course.id) ?? [];
        const courseOverdue = dueAt !== null && dueAt < now;
        // A lesson added after someone finished the course does not make them late.
        if ((!pastDueModules.length && !courseOverdue) || isEnrollmentCompleted(enrollment)) continue;

        const completedChapters = enrollment ? completedChaptersByEnrollment.get(enrollment.id) : undefined;
        const modMap = moduleChaptersByCourse.get(course.id);
        let overdueModules = courseOverdue ? 1 : 0;

        for (const moduleId of pastDueModules) {
          const chapterIds = modMap?.get(moduleId) ?? [];
          if (chapterIds.length === 0) continue;
          const allDone = completedChapters ? chapterIds.every((id) => completedChapters.has(id)) : false;
          if (!allDone) overdueModules += 1;
        }

        if (overdueModules > 0) {
          teamOverdueUserIds.add(member.userId);
          globalOverdueUserIds.add(member.userId);
          overdueEmployees.push({
            userId: member.userId,
            name: member.user.name ?? member.user.email,
            email: member.user.email,
            teamId: team.id,
            teamName: team.name,
            courseId: course.id,
            courseTitle: course.title,
            overdueModules,
            percentComplete,
            lastActiveAt: enrollment?.lastActiveAt?.toISOString() ?? null,
          });
        }
      }
    }

    teams.push({
      id: team.id,
      name: team.name,
      teacherName: team.teacher.name ?? team.teacher.email ?? "Unassigned",
      memberCount: team.members.length,
      courseCount: team.courses.length,
      avgProgressPercent: teamPairCount > 0 ? Math.round(teamProgressSum / teamPairCount) : 0,
      overdueCount: teamOverdueUserIds.size,
      nextDueAt: nextDueAt?.toISOString() ?? null,
    });
  }

  teams.sort(
    (a, b) => b.overdueCount - a.overdueCount || a.avgProgressPercent - b.avgProgressPercent || a.name.localeCompare(b.name),
  );

  overdueEmployees.sort(
    (a, b) => b.overdueModules - a.overdueModules || a.percentComplete - b.percentComplete || a.name.localeCompare(b.name),
  );

  const totalSeconds30d = studyAggregate._sum.activeSeconds ?? 0;
  const learningHours30d = Math.round((totalSeconds30d / 3600) * 10) / 10;
  const averageAssessmentScorePercent = totalMaxScoreSum > 0 ? Math.round((totalScoreSum / totalMaxScoreSum) * 100) : null;

  return {
    organizationId: org.id,
    generatedAt: now.toISOString(),
    kpis: {
      overallCompletionPercent,
      onTimeEmployeeCount: Math.max(0, assignedEmployeeIds.size - globalOverdueUserIds.size),
      overdueEmployeeCount: globalOverdueUserIds.size,
      totalEmployees: assignedEmployeeIds.size,
      activeEmployees7d: activeEmployeeIds7d.size,
      learningHours30d,
      averageAssessmentScorePercent,
    },
    seats: {
      totalSeats,
      assignedSeats,
      remainingSeats,
      utilizationPercent: toPercent(assignedSeats, totalSeats),
      pools,
    },
    teams,
    overdueEmployees: overdueEmployees.slice(0, MAX_OVERDUE_ROWS),
  };
}
