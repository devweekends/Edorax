import type {
  TeachDashboardActivityItem,
  TeachDashboardAttentionItem,
  TeachDashboardAttentionReason,
  TeachDashboardClassSnapshot,
  TeachDashboardView,
} from "../../shared/api/teach-dashboard.js";
import { prisma } from "../../db/prisma.js";
import type { SessionUser } from "../../types/auth.js";
import { CONFIRMED_ENROLLMENT_WHERE } from "../enrollment/lifecycle.js";
import { closedWrongCheckpoints } from "../progress/attention.js";
import { mentoredCoursesWhere } from "./access.js";
import { activityState, average } from "./helpers.js";
import { WAITING_ON_MENTOR_SELECT, isWaitingOnMentor } from "./help-waiting.js";

const ATTENTION_LIMIT = 12;
const ACTIVITY_LIMIT = 15;
const CLASS_LIMIT = 6;

const REASON_WEIGHT: Record<TeachDashboardAttentionReason, number> = {
  overdue: 100,
  "waiting-help": 60,
  "waiting-review": 40,
  "stuck-checkpoint": 25,
  inactive: 10,
};

function priorityScore(item: TeachDashboardAttentionItem): number {
  const base = item.reasons.reduce((sum, reason) => sum + REASON_WEIGHT[reason], 0);
  return base + item.overdueCount * 15 + item.openHelpCount * 10 + item.pendingReviews * 5;
}

/**
 * Instructor Command Center (`/workspace`): cross-course KPIs, prioritized
 * attention queue, active class snapshots, and recent learner activity feed.
 * Scoped strictly to courses this user teaches and active classes they run.
 */
export async function loadTeachDashboard(user: SessionUser, now = new Date()): Promise<TeachDashboardView> {
  const nowMs = now.getTime();

  const [courses, classes] = await Promise.all([
    prisma.course.findMany({
      where: mentoredCoursesWhere(user, "SUBMISSION_EVALUATOR"),
      select: { id: true, slug: true, title: true, status: true },
    }),
    prisma.teachingClass.findMany({
      where: { teacherId: user.id, organizationId: null, archivedAt: null },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        name: true,
        organization: { select: { name: true, type: true } },
        members: { select: { userId: true } },
        courses: { select: { courseId: true } },
        dueDates: {
          select: {
            moduleId: true,
            dueAt: true,
            module: {
              select: {
                courseId: true,
                chapters: {
                  where: { archivedAt: null, publishedAt: { not: null } },
                  select: { id: true },
                },
              },
            },
          },
        },
      },
    }),
  ]);

  const courseIds = courses.map((course) => course.id);
  const courseById = new Map(courses.map((course) => [course.id, course]));

  const [enrollments, openThreads, recentCompletions, recentSubmissions, recentCapstones] = courseIds.length
    ? await Promise.all([
        prisma.enrollment.findMany({
          where: { courseId: { in: courseIds }, ...CONFIRMED_ENROLLMENT_WHERE },
          select: {
            id: true,
            userId: true,
            courseId: true,
            status: true,
            percentComplete: true,
            pendingReviews: true,
            lastActiveAt: true,
            user: { select: { name: true, email: true } },
          },
        }),
        prisma.helpThread.findMany({
          where: { courseId: { in: courseIds }, status: "OPEN" },
          orderBy: { updatedAt: "desc" },
          select: {
            id: true,
            courseId: true,
            updatedAt: true,
            mentee: { select: { name: true, email: true } },
            chapter: { select: { title: true } },
            ...WAITING_ON_MENTOR_SELECT,
          },
        }),
        prisma.chapterProgress.findMany({
          where: {
            status: "COMPLETED",
            completedAt: { not: null },
            enrollment: { courseId: { in: courseIds }, ...CONFIRMED_ENROLLMENT_WHERE },
          },
          orderBy: { completedAt: "desc" },
          take: ACTIVITY_LIMIT,
          select: {
            id: true,
            completedAt: true,
            chapter: { select: { title: true } },
            enrollment: {
              select: {
                id: true,
                userId: true,
                courseId: true,
                user: { select: { name: true, email: true } },
              },
            },
          },
        }),
        prisma.response.findMany({
          where: {
            status: { in: ["SUBMITTED", "PENDING_REVIEW"] },
            block: { chapter: { courseId: { in: courseIds } } },
          },
          orderBy: { submittedAt: "desc" },
          take: ACTIVITY_LIMIT,
          select: {
            id: true,
            status: true,
            submittedAt: true,
            userId: true,
            user: { select: { name: true, email: true } },
            block: {
              select: {
                type: true,
                chapter: { select: { title: true, courseId: true } },
              },
            },
          },
        }),
        prisma.capstoneCheck.findMany({
          where: { block: { chapter: { courseId: { in: courseIds } } } },
          orderBy: { createdAt: "desc" },
          take: ACTIVITY_LIMIT,
          select: {
            id: true,
            status: true,
            percent: true,
            createdAt: true,
            userId: true,
            enrollmentId: true,
            user: { select: { name: true, email: true } },
            block: {
              select: {
                chapter: { select: { title: true, courseId: true } },
              },
            },
          },
        }),
      ])
    : [[], [], [], [], []];

  // Collect overdue module due dates across active classes.
  const pastDueModuleIds = new Set<string>();
  const pastDueChapterIds = new Set<string>();
  const classMemberIds = new Set<string>();
  for (const cls of classes) {
    for (const member of cls.members) classMemberIds.add(member.userId);
    for (const due of cls.dueDates) {
      if (due.dueAt.getTime() < nowMs && due.module.chapters.length > 0) {
        pastDueModuleIds.add(due.moduleId);
        for (const ch of due.module.chapters) pastDueChapterIds.add(ch.id);
      }
    }
  }

  const [completedDueProgress, wrongResponses] = await Promise.all([
    pastDueChapterIds.size && classMemberIds.size
      ? prisma.chapterProgress.findMany({
          where: {
            status: "COMPLETED",
            chapterId: { in: [...pastDueChapterIds] },
            enrollment: { userId: { in: [...classMemberIds] }, ...CONFIRMED_ENROLLMENT_WHERE },
          },
          select: { chapterId: true, enrollment: { select: { userId: true } } },
        })
      : [],
    enrollments.length
      ? prisma.response.findMany({
          where: {
            enrollmentId: { in: enrollments.map((e) => e.id) },
            isCorrect: false,
            block: { type: { in: ["QUIZ", "PREDICT", "CODE"] }, archivedAt: null },
          },
          select: {
            enrollmentId: true,
            blockId: true,
            attempt: true,
            isCorrect: true,
            block: {
              select: {
                type: true,
                config: true,
                chapter: { select: { slug: true, title: true, course: { select: { slug: true, title: true } } } },
              },
            },
          },
        })
      : [],
  ]);

  // Index completed chapters per user for overdue checks.
  const completedChaptersByUser = new Map<string, Set<string>>();
  for (const row of completedDueProgress) {
    if (!row.enrollment.userId) continue;
    const set = completedChaptersByUser.get(row.enrollment.userId) ?? new Set<string>();
    set.add(row.chapterId);
    completedChaptersByUser.set(row.enrollment.userId, set);
  }

  // Compute overdue counts per class and per (userId, courseId).
  const overdueLearnersSet = new Set<string>();
  const overdueByUserCourse = new Map<string, number>();
  const classSnapshots: TeachDashboardClassSnapshot[] = classes.slice(0, CLASS_LIMIT).map((cls) => {
    let classOverdue = 0;
    let nextDueAt: Date | null = null;
    for (const due of cls.dueDates) {
      if (due.dueAt.getTime() >= nowMs) {
        if (!nextDueAt || due.dueAt.getTime() < nextDueAt.getTime()) nextDueAt = due.dueAt;
        continue;
      }
      if (!pastDueModuleIds.has(due.moduleId)) continue;
      const requiredChapters = due.module.chapters.map((ch) => ch.id);
      for (const member of cls.members) {
        const done = completedChaptersByUser.get(member.userId);
        const finished = requiredChapters.every((chId) => done?.has(chId));
        if (!finished) {
          classOverdue += 1;
          overdueLearnersSet.add(member.userId);
          const key = `${member.userId}:${due.module.courseId}`;
          overdueByUserCourse.set(key, (overdueByUserCourse.get(key) ?? 0) + 1);
        }
      }
    }
    return {
      id: cls.id,
      name: cls.name,
      organizationName: cls.organization?.name ?? null,
      organizationType: cls.organization?.type ?? null,
      memberCount: cls.members.length,
      courseCount: cls.courses.length,
      overdueCount: classOverdue,
      nextDueAt: nextDueAt ? nextDueAt.toISOString() : null,
      href: `/classes/${cls.id}`,
    };
  });

  // Also count overdue learners in any remaining classes beyond CLASS_LIMIT for accurate KPIs.
  for (const cls of classes.slice(CLASS_LIMIT)) {
    for (const due of cls.dueDates) {
      if (!pastDueModuleIds.has(due.moduleId)) continue;
      const requiredChapters = due.module.chapters.map((ch) => ch.id);
      for (const member of cls.members) {
        const done = completedChaptersByUser.get(member.userId);
        if (!requiredChapters.every((chId) => done?.has(chId))) {
          overdueLearnersSet.add(member.userId);
          const key = `${member.userId}:${due.module.courseId}`;
          overdueByUserCourse.set(key, (overdueByUserCourse.get(key) ?? 0) + 1);
        }
      }
    }
  }

  // Open help threads waiting on mentor, indexed by (menteeId, courseId).
  const waitingThreads = openThreads.filter(isWaitingOnMentor);
  const waitingHelpByUserCourse = new Map<string, number>();
  for (const thread of waitingThreads) {
    const key = `${thread.menteeId}:${thread.courseId}`;
    waitingHelpByUserCourse.set(key, (waitingHelpByUserCourse.get(key) ?? 0) + 1);
  }

  // Stuck closed-wrong checkpoints per enrollment.
  const responsesByEnrollment = new Map<string, typeof wrongResponses>();
  for (const resp of wrongResponses) {
    const list = responsesByEnrollment.get(resp.enrollmentId) ?? [];
    list.push(resp);
    responsesByEnrollment.set(resp.enrollmentId, list);
  }

  // Compute unique learners, active 7d, and attention queue.
  const uniqueLearners = new Set<string>();
  const activeLearners7d = new Set<string>();
  let totalPendingReviews = 0;
  const attentionCandidates: TeachDashboardAttentionItem[] = [];

  for (const enrollment of enrollments) {
    if (!enrollment.userId || !enrollment.user) continue;
    uniqueLearners.add(enrollment.userId);
    const state = activityState(enrollment.lastActiveAt, nowMs);
    if (state === "recent") activeLearners7d.add(enrollment.userId);
    totalPendingReviews += enrollment.pendingReviews;

    const course = courseById.get(enrollment.courseId);
    if (!course) continue;

    const key = `${enrollment.userId}:${enrollment.courseId}`;
    const overdueCount = overdueByUserCourse.get(key) ?? 0;
    const openHelpCount = waitingHelpByUserCourse.get(key) ?? 0;
    const stuckCount = closedWrongCheckpoints(responsesByEnrollment.get(enrollment.id) ?? []).length;

    const reasons: TeachDashboardAttentionReason[] = [];
    if (overdueCount > 0) reasons.push("overdue");
    if (openHelpCount > 0) reasons.push("waiting-help");
    if (enrollment.pendingReviews > 0) reasons.push("waiting-review");
    if (stuckCount > 0) reasons.push("stuck-checkpoint");
    if (enrollment.status === "IN_PROGRESS" && state === "inactive") reasons.push("inactive");

    if (reasons.length > 0) {
      attentionCandidates.push({
        id: enrollment.id,
        enrollmentId: enrollment.id,
        userId: enrollment.userId,
        learnerName: enrollment.user.name ?? enrollment.user.email,
        learnerEmail: enrollment.user.email,
        courseId: course.id,
        courseSlug: course.slug,
        courseTitle: course.title,
        percentComplete: enrollment.percentComplete,
        lastActiveAt: enrollment.lastActiveAt ? enrollment.lastActiveAt.toISOString() : null,
        reasons,
        overdueCount,
        pendingReviews: enrollment.pendingReviews,
        openHelpCount,
        href: `/learners/${enrollment.userId}`,
      });
    }
  }

  const attentionQueue = attentionCandidates
    .sort((a, b) => priorityScore(b) - priorityScore(a) || a.learnerName.localeCompare(b.learnerName))
    .slice(0, ATTENTION_LIMIT);

  // Merge recent activity items across completions, submissions, help requests, and capstones.
  const activity: TeachDashboardActivityItem[] = [];

  for (const item of recentCompletions) {
    const course = courseById.get(item.enrollment.courseId);
    if (!course || !item.completedAt || !item.enrollment.userId || !item.enrollment.user) continue;
    activity.push({
      id: `ch:${item.id}`,
      kind: "chapter_completed",
      learnerId: item.enrollment.userId,
      learnerName: item.enrollment.user.name ?? item.enrollment.user.email,
      courseSlug: course.slug,
      courseTitle: course.title,
      detail: `Completed ${item.chapter.title}`,
      occurredAt: item.completedAt.toISOString(),
      href: `/learners/${item.enrollment.userId}`,
    });
  }

  for (const resp of recentSubmissions) {
    const course = courseById.get(resp.block.chapter.courseId);
    if (!course) continue;
    activity.push({
      id: `resp:${resp.id}`,
      kind: "submission",
      learnerId: resp.userId,
      learnerName: resp.user.name ?? resp.user.email,
      courseSlug: course.slug,
      courseTitle: course.title,
      detail: resp.status === "PENDING_REVIEW"
        ? `Submitted answer for review in ${resp.block.chapter.title}`
        : `Submitted ${resp.block.type.toLowerCase()} in ${resp.block.chapter.title}`,
      occurredAt: resp.submittedAt.toISOString(),
      href: resp.status === "PENDING_REVIEW" ? `/review/${resp.id}` : `/learners/${resp.userId}`,
    });
  }

  for (const thread of waitingThreads.slice(0, ACTIVITY_LIMIT)) {
    const course = courseById.get(thread.courseId);
    if (!course) continue;
    activity.push({
      id: `help:${thread.id}`,
      kind: "help_request",
      learnerId: thread.menteeId,
      learnerName: thread.mentee.name ?? thread.mentee.email,
      courseSlug: course.slug,
      courseTitle: course.title,
      detail: thread.chapter ? `Asked for help in ${thread.chapter.title}` : "Opened a help question",
      occurredAt: thread.updatedAt.toISOString(),
      href: `/help/${thread.id}`,
    });
  }

  for (const check of recentCapstones) {
    const course = courseById.get(check.block.chapter.courseId);
    if (!course) continue;
    const scoreText = check.percent !== null ? ` (${check.percent}%)` : "";
    activity.push({
      id: `cap:${check.id}`,
      kind: "capstone_check",
      learnerId: check.userId,
      learnerName: check.user.name ?? check.user.email,
      courseSlug: course.slug,
      courseTitle: course.title,
      detail: `Ran capstone check in ${check.block.chapter.title}${scoreText}`,
      occurredAt: check.createdAt.toISOString(),
      href: `/courses/${course.slug}/mentees/${check.enrollmentId}`,
    });
  }

  const recentActivity = activity
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .slice(0, ACTIVITY_LIMIT);

  return {
    kpis: {
      totalCourses: courses.length,
      publishedCourses: courses.filter((course) => course.status === "PUBLISHED").length,
      activeClasses: classes.length,
      totalLearners: uniqueLearners.size,
      activeLearners7d: activeLearners7d.size,
      averageCompletionPercent: average(enrollments.map((enrollment) => enrollment.percentComplete)),
      pendingReviews: totalPendingReviews,
      openHelpThreads: waitingThreads.length,
      overdueLearners: overdueLearnersSet.size,
    },
    attentionQueue,
    classes: classSnapshots,
    recentActivity,
  };
}
