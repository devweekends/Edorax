import type { OrganizationReportFilters, OrganizationReportRow, OrganizationReportStatus } from "../../shared/api/organizations.js";
import type { SessionUser } from "../../types/auth.js";
import { prisma } from "../../db/prisma.js";
import { ForbiddenError } from "../../utils/errors.js";
import { requireMembership } from "./members.js";
import { getOrganizationPolicy } from "./policies.js";

export type { OrganizationReportFilters, OrganizationReportRow, OrganizationReportStatus };

export type OrganizationReportDataOptions = OrganizationReportFilters & {
  teacherId?: string;
  now?: Date;
};

type EnrollmentSnapshot = {
  id: string;
  userId: string | null;
  courseId: string;
  lifecycle: string;
  status: string;
  percentComplete: number;
  totalScore: number;
  maxScore: number;
  lastActiveAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  certificate: { id: string; revokedAt: Date | null } | null;
};

const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/;

function isEnrollmentCompleted(enrollment: EnrollmentSnapshot | undefined): boolean {
  return Boolean(
    enrollment &&
    (enrollment.lifecycle === "COMPLETED" || enrollment.status === "COMPLETED" || enrollment.completedAt !== null),
  );
}

function matchesReportStatus(
  enrollment: EnrollmentSnapshot | undefined,
  overdueModules: number,
  status: OrganizationReportStatus,
): boolean {
  const isCompleted = isEnrollmentCompleted(enrollment);
  const isNotStarted = !enrollment || (
    enrollment.status === "ASSIGNED" &&
    enrollment.percentComplete === 0 &&
    !enrollment.startedAt &&
    !enrollment.completedAt &&
    enrollment.lifecycle !== "COMPLETED"
  );
  switch (status) {
    case "completed":
      return isCompleted;
    case "not_started":
      return isNotStarted;
    case "overdue":
      return overdueModules > 0;
    case "in_progress":
      return !isCompleted && !isNotStarted;
  }
}

export async function organizationReport(
  user: SessionUser,
  organizationId: string,
  filters: OrganizationReportFilters & { exportCsv?: boolean } = {},
): Promise<OrganizationReportRow[]> {
  const member = await requireMembership(user, organizationId);
  if (member.role !== "ADMIN" && member.role !== "MENTOR") {
    throw new ForbiddenError("Only an organisation admin or mentor can view reports.", "ORGANIZATION_REPORT_FORBIDDEN");
  }
  const policy = await getOrganizationPolicy(organizationId);
  if (!policy.effective.reportsEnabled) throw new ForbiddenError("Organization reports are disabled by policy.", "ORGANIZATION_REPORTS_DISABLED");
  if (filters.exportCsv && !policy.effective.csvExportsEnabled) throw new ForbiddenError("CSV exports are disabled by organization policy.", "ORGANIZATION_CSV_EXPORT_DISABLED");
  const { exportCsv: _exportCsv, ...reportFilters } = filters;
  return organizationReportData(organizationId, {
    ...reportFilters,
    teacherId: member.role === "MENTOR" ? user.id : undefined,
  });
}

export async function organizationReportData(
  organizationId: string,
  options: OrganizationReportDataOptions = {},
): Promise<OrganizationReportRow[]> {
  const now = options.now ?? new Date();
  const searchQuery = options.search?.trim().toLowerCase() ?? "";

  const classes = await prisma.teachingClass.findMany({
    where: {
      organizationId,
      ...(options.teacherId ? { teacherId: options.teacherId } : {}),
      ...(options.teamId ? { id: options.teamId } : {}),
    },
    select: {
      id: true,
      name: true,
      members: { select: { userId: true, user: { select: { name: true, email: true } } } },
      courses: {
        ...(options.courseId ? { where: { courseId: options.courseId } } : {}),
        select: { course: { select: { id: true, title: true } } },
      },
      dueDates: {
        where: { dueAt: { lt: now } },
        select: { moduleId: true, module: { select: { courseId: true } } },
      },
    },
  });

  const pairs = new Map<string, {
    userId: string;
    user: { name: string | null; email: string };
    courseId: string;
    course: string;
    teams: Set<string>;
    dueModuleIds: Set<string>;
  }>();

  for (const team of classes) {
    for (const member of team.members) {
      if (searchQuery) {
        const nameMatch = (member.user.name ?? "").toLowerCase().includes(searchQuery);
        const emailMatch = member.user.email.toLowerCase().includes(searchQuery);
        if (!nameMatch && !emailMatch) continue;
      }
      for (const { course } of team.courses) {
        const key = `${member.userId}:${course.id}`;
        const row = pairs.get(key) ?? {
          userId: member.userId,
          user: member.user,
          courseId: course.id,
          course: course.title,
          teams: new Set<string>(),
          dueModuleIds: new Set<string>(),
        };
        row.teams.add(team.name);
        for (const due of team.dueDates) {
          if (due.module.courseId === course.id) {
            row.dueModuleIds.add(due.moduleId);
          }
        }
        pairs.set(key, row);
      }
    }
  }

  if (!pairs.size) return [];

  const userIds = [...new Set([...pairs.values()].map((row) => row.userId))];
  const courseIds = [...new Set([...pairs.values()].map((row) => row.courseId))];
  const allDueModuleIds = [...new Set([...pairs.values()].flatMap((row) => [...row.dueModuleIds]))];

  const enrollments = await prisma.enrollment.findMany({
    where: { userId: { in: userIds }, courseId: { in: courseIds } },
    select: {
      id: true,
      userId: true,
      courseId: true,
      lifecycle: true,
      status: true,
      percentComplete: true,
      totalScore: true,
      maxScore: true,
      lastActiveAt: true,
      startedAt: true,
      completedAt: true,
      certificate: { select: { id: true, revokedAt: true } },
    },
  });

  const enrollmentIds = enrollments.map((row) => row.id);
  const [activity, dueChapters, completedChapters] = await Promise.all([
    enrollmentIds.length
      ? prisma.dailyActivity.groupBy({ by: ["enrollmentId"], where: { enrollmentId: { in: enrollmentIds } }, _sum: { activeSeconds: true } })
      : [],
    allDueModuleIds.length
      ? prisma.chapter.findMany({ where: { moduleId: { in: allDueModuleIds }, archivedAt: null, publishedAt: { not: null } }, select: { id: true, moduleId: true } })
      : [],
    allDueModuleIds.length && enrollmentIds.length
      ? prisma.chapterProgress.findMany({
          where: { enrollmentId: { in: enrollmentIds }, status: "COMPLETED", chapter: { moduleId: { in: allDueModuleIds } } },
          select: { enrollmentId: true, chapterId: true },
        })
      : [],
  ]);

  const secondsByEnrollment = new Map(activity.map((row) => [row.enrollmentId, row._sum.activeSeconds ?? 0]));
  const enrollmentByKey = new Map(enrollments.map((row) => [`${row.userId}:${row.courseId}`, row]));

  const chaptersByModule = new Map<string, string[]>();
  for (const chapter of dueChapters) {
    if (!chapter.moduleId) continue;
    const list = chaptersByModule.get(chapter.moduleId) ?? [];
    list.push(chapter.id);
    chaptersByModule.set(chapter.moduleId, list);
  }

  const completedByEnrollment = new Map<string, Set<string>>();
  for (const row of completedChapters) {
    const set = completedByEnrollment.get(row.enrollmentId) ?? new Set<string>();
    set.add(row.chapterId);
    completedByEnrollment.set(row.enrollmentId, set);
  }

  const rows: OrganizationReportRow[] = [];
  for (const [key, pair] of pairs.entries()) {
    const enrollment = enrollmentByKey.get(key);
    const completed = isEnrollmentCompleted(enrollment);
    const completedSet = enrollment ? completedByEnrollment.get(enrollment.id) : undefined;
    let overdueModules = 0;
    if (!completed) {
      for (const moduleId of pair.dueModuleIds) {
        const moduleChapterIds = chaptersByModule.get(moduleId) ?? [];
        if (moduleChapterIds.length > 0 && !moduleChapterIds.every((id) => completedSet?.has(id))) {
          overdueModules += 1;
        }
      }
    }

    if (options.status && !matchesReportStatus(enrollment, overdueModules, options.status)) {
      continue;
    }

    const scorePercent = enrollment && enrollment.maxScore > 0
      ? Math.round((enrollment.totalScore / enrollment.maxScore) * 100)
      : null;

    rows.push({
      memberId: pair.userId,
      memberName: pair.user.name ?? pair.user.email,
      email: pair.user.email,
      team: [...pair.teams].join(", "),
      courseId: pair.courseId,
      course: pair.course,
      enrollment: enrollment?.lifecycle ?? "NOT_ENROLLED",
      progressPercent: enrollment?.percentComplete ?? 0,
      scorePercent,
      overdueModules,
      lastActiveAt: enrollment?.lastActiveAt?.toISOString() ?? null,
      completedAt: enrollment?.completedAt?.toISOString() ?? null,
      timeSpentSeconds: enrollment ? secondsByEnrollment.get(enrollment.id) ?? 0 : 0,
      certificateIssued: Boolean(enrollment?.certificate && !enrollment.certificate.revokedAt),
    });
  }

  return rows.sort((a, b) => a.memberName.localeCompare(b.memberName) || a.course.localeCompare(b.course));
}

export async function organizationReportCsv(
  user: SessionUser,
  organizationId: string,
  filters: OrganizationReportFilters = {},
) {
  const rows = await organizationReport(user, organizationId, { ...filters, exportCsv: true });
  const fields: Array<keyof OrganizationReportRow> = [
    "memberName",
    "email",
    "team",
    "course",
    "enrollment",
    "progressPercent",
    "scorePercent",
    "overdueModules",
    "lastActiveAt",
    "completedAt",
    "timeSpentSeconds",
    "certificateIssued",
  ];
  const quote = (value: unknown) => {
    const raw = String(value ?? "");
    const safe = typeof value === "string" && CSV_FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [fields.join(","), ...rows.map((row) => fields.map((field) => quote(row[field])).join(","))].join("\r\n");
}
