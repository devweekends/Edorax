import type {
  EducatorCohortHealthRow,
  EducatorCourseSnapshotRow,
  EducatorDailyActivityPoint,
  EducatorDistributionBucket,
  EducatorInstructorClassRef,
  EducatorInstructorWorkloadRow,
  EducatorOrgDashboardView,
} from "../../shared/api/org-educator-dashboard.js";
import { prisma } from "../../db/prisma.js";
import type { SessionUser } from "../../types/auth.js";
import { ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { CONFIRMED_ENROLLMENT_WHERE } from "../enrollment/lifecycle.js";
import { WAITING_ON_MENTOR_SELECT, isWaitingOnMentor } from "../teach/help-waiting.js";
import { requireOrganizationAdmin } from "./members.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * DAY_MS;
const THIRTY_DAYS_MS = 30 * DAY_MS;
const SERIES_DAYS = 30;

function isCompletedEnrollment(enrollment: {
  status: string;
  lifecycle: string;
  completedAt: Date | null;
}): boolean {
  return enrollment.status === "COMPLETED" || enrollment.lifecycle === "COMPLETED" || enrollment.completedAt !== null;
}

function roundAverage(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function roundAverageOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  return roundAverage(values);
}

function scorePercentFor(enrollment: { totalScore: number; maxScore: number }): number | null {
  if (enrollment.maxScore <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((enrollment.totalScore / enrollment.maxScore) * 100)));
}

function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildDailySeries(
  now: Date,
  dayCount: number,
  rows: Array<{ enrollmentId: string; date: Date; activeSeconds: number }>,
  enrollmentUserMap: Map<string, string | null>,
  allowedEnrollments?: Set<string>
): EducatorDailyActivityPoint[] {
  const startUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (dayCount - 1)));
  const buckets = new Map<string, { seconds: number; learners: Set<string> }>();
  const keys: string[] = [];

  for (let i = 0; i < dayCount; i++) {
    const key = utcDateKey(new Date(startUtc.getTime() + i * DAY_MS));
    keys.push(key);
    buckets.set(key, { seconds: 0, learners: new Set<string>() });
  }

  for (const row of rows) {
    if (allowedEnrollments && !allowedEnrollments.has(row.enrollmentId)) continue;
    const key = utcDateKey(row.date);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.seconds += row.activeSeconds;
    const userId = enrollmentUserMap.get(row.enrollmentId);
    if (userId && row.activeSeconds > 0) {
      bucket.learners.add(userId);
    }
  }

  return keys.map((date) => {
    const bucket = buckets.get(date)!;
    return {
      date,
      activeLearners: bucket.learners.size,
      studyMinutes: Math.round(bucket.seconds / 60),
    };
  });
}

/**
 * Academic and cohort overview for an EDUCATION organization admin.
 * Rejects non-admins and COMPANY workspaces.
 */
export async function loadEducatorOrgDashboard(
  user: SessionUser,
  organizationId: string,
  now = new Date()
): Promise<EducatorOrgDashboardView> {
  await requireOrganizationAdmin(user, organizationId);

  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, name: true, type: true },
  });
  if (!organization) throw new NotFoundError("Organization not found.");
  if (organization.type !== "EDUCATION") {
    throw new ForbiddenError(
      "Educator dashboard is only available for education organizations.",
      "ORGANIZATION_TYPE_NOT_ALLOWED"
    );
  }

  const sevenDaysAgo = new Date(now.getTime() - SEVEN_DAYS_MS);
  const thirtyDaysAgo = new Date(now.getTime() - THIRTY_DAYS_MS);
  const seriesStartUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (SERIES_DAYS - 1))
  );
  const sevenDayStartUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6)
  );

  const [classes, orgCourses, staffMembers] = await Promise.all([
    prisma.teachingClass.findMany({
      where: { organizationId, archivedAt: null },
      orderBy: [{ createdAt: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        teacherId: true,
        teacher: { select: { id: true, name: true, email: true, image: true } },
        members: { select: { userId: true } },
        courses: {
          orderBy: { order: "asc" },
          select: {
            courseId: true,
            course: { select: { id: true, slug: true, title: true, coverUrl: true, mentorId: true } },
          },
        },
        dueDates: {
          orderBy: { dueAt: "asc" },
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
    prisma.course.findMany({
      where: { organizationId },
      orderBy: { title: "asc" },
      select: { id: true, slug: true, title: true, coverUrl: true, mentorId: true },
    }),
    prisma.organizationMember.findMany({
      where: { organizationId, role: { in: ["ADMIN", "MENTOR"] } },
      orderBy: { createdAt: "asc" },
      select: {
        userId: true,
        role: true,
        user: { select: { id: true, name: true, email: true, image: true } },
      },
    }),
  ]);

  const orgOwnedCourseIds = new Set(orgCourses.map((course) => course.id));
  const courseMap = new Map<
    string,
    { id: string; slug: string; title: string; coverUrl: string | null; mentorId: string }
  >();
  for (const course of orgCourses) courseMap.set(course.id, course);
  for (const cls of classes) {
    for (const entry of cls.courses) {
      if (!courseMap.has(entry.course.id)) courseMap.set(entry.course.id, entry.course);
    }
  }

  const allCourseIds = [...courseMap.keys()];
  const classMemberIds = new Set<string>();
  const classCourseIds = new Set<string>();
  const classMemberCoursePairs = new Set<string>();

  for (const cls of classes) {
    for (const member of cls.members) classMemberIds.add(member.userId);
    for (const entry of cls.courses) {
      classCourseIds.add(entry.courseId);
      for (const member of cls.members) {
        classMemberCoursePairs.add(`${member.userId}:${entry.courseId}`);
      }
    }
  }

  const enrollmentOrClauses = [
    ...(orgOwnedCourseIds.size ? [{ courseId: { in: [...orgOwnedCourseIds] } }] : []),
    ...(classMemberIds.size && classCourseIds.size
      ? [{ userId: { in: [...classMemberIds] }, courseId: { in: [...classCourseIds] } }]
      : []),
  ];

  const [rawEnrollments, rawOpenThreads] = await Promise.all([
    enrollmentOrClauses.length
      ? prisma.enrollment.findMany({
          where: { ...CONFIRMED_ENROLLMENT_WHERE, OR: enrollmentOrClauses },
          select: {
            id: true,
            courseId: true,
            userId: true,
            status: true,
            lifecycle: true,
            percentComplete: true,
            totalScore: true,
            maxScore: true,
            pendingReviews: true,
            lastActiveAt: true,
            completedAt: true,
          },
        })
      : [],
    allCourseIds.length
      ? prisma.helpThread.findMany({
          where: { courseId: { in: allCourseIds }, status: "OPEN" },
          select: {
            id: true,
            courseId: true,
            ...WAITING_ON_MENTOR_SELECT,
          },
        })
      : [],
  ]);

  const enrollments = rawEnrollments.filter(
    (enrollment) =>
      orgOwnedCourseIds.has(enrollment.courseId) ||
      (enrollment.userId !== null && classMemberCoursePairs.has(`${enrollment.userId}:${enrollment.courseId}`))
  );

  const openThreadsWaiting = rawOpenThreads.filter(
    (thread) =>
      (orgOwnedCourseIds.has(thread.courseId) ||
        classMemberPairsHas(classMemberCoursePairs, thread.menteeId, thread.courseId)) &&
      isWaitingOnMentor(thread)
  );

  const enrollmentIds = enrollments.map((enrollment) => enrollment.id);

  const pastDueChapterIds = new Set<string>();
  for (const cls of classes) {
    for (const due of cls.dueDates) {
      if (due.dueAt < now) {
        for (const chapter of due.module.chapters) pastDueChapterIds.add(chapter.id);
      }
    }
  }

  const [certificates, completedChapterRows, dailyActivityRows] = await Promise.all([
    enrollmentIds.length
      ? prisma.certificate.findMany({
          where: { revokedAt: null, enrollmentId: { in: enrollmentIds } },
          select: { id: true, courseId: true, issuedAt: true },
        })
      : [],
    enrollmentIds.length && pastDueChapterIds.size
      ? prisma.chapterProgress.findMany({
          where: {
            enrollmentId: { in: enrollmentIds },
            chapterId: { in: [...pastDueChapterIds] },
            status: "COMPLETED",
          },
          select: { enrollmentId: true, chapterId: true },
        })
      : [],
    enrollmentIds.length
      ? prisma.dailyActivity.findMany({
          where: {
            enrollmentId: { in: enrollmentIds },
            date: { gte: seriesStartUtc },
          },
          select: { enrollmentId: true, date: true, activeSeconds: true },
        })
      : [],
  ]);

  const enrollmentByUserCourse = new Map<string, (typeof enrollments)[number]>();
  const enrollmentUserMap = new Map<string, string | null>();
  for (const enrollment of enrollments) {
    enrollmentUserMap.set(enrollment.id, enrollment.userId);
    if (enrollment.userId) {
      enrollmentByUserCourse.set(`${enrollment.userId}:${enrollment.courseId}`, enrollment);
    }
  }

  const completedChaptersByEnrollment = new Map<string, Set<string>>();
  for (const row of completedChapterRows) {
    let set = completedChaptersByEnrollment.get(row.enrollmentId);
    if (!set) {
      set = new Set<string>();
      completedChaptersByEnrollment.set(row.enrollmentId, set);
    }
    set.add(row.chapterId);
  }

  const seconds7dByEnrollment = new Map<string, number>();
  const seconds30dByEnrollment = new Map<string, number>();
  for (const row of dailyActivityRows) {
    seconds30dByEnrollment.set(row.enrollmentId, (seconds30dByEnrollment.get(row.enrollmentId) ?? 0) + row.activeSeconds);
    if (row.date >= sevenDayStartUtc) {
      seconds7dByEnrollment.set(row.enrollmentId, (seconds7dByEnrollment.get(row.enrollmentId) ?? 0) + row.activeSeconds);
    }
  }

  // KPIs.
  const allLearnerIds = new Set<string>(classMemberIds);
  const activeLearnerIds = new Set<string>();
  const classActiveLearnerIds = new Set<string>();
  let completedEnrollmentCount = 0;
  let totalPendingReviews = 0;
  let studySeconds7d = 0;
  let studySeconds30d = 0;

  const progressCounts = {
    notStarted: 0,
    q1: 0,
    q2: 0,
    q3: 0,
    q4: 0,
    completed: 0,
  };
  const scoreCounts = {
    s90: 0,
    s80: 0,
    s60: 0,
    below60: 0,
  };
  const scorePercents: number[] = [];

  for (const enrollment of enrollments) {
    if (enrollment.userId) {
      allLearnerIds.add(enrollment.userId);
      if (enrollment.lastActiveAt && enrollment.lastActiveAt >= sevenDaysAgo) {
        activeLearnerIds.add(enrollment.userId);
        if (classMemberIds.has(enrollment.userId)) {
          classActiveLearnerIds.add(enrollment.userId);
        }
      }
    }
    const done = isCompletedEnrollment(enrollment);
    if (done) completedEnrollmentCount += 1;
    totalPendingReviews += enrollment.pendingReviews;
    studySeconds7d += seconds7dByEnrollment.get(enrollment.id) ?? 0;
    studySeconds30d += seconds30dByEnrollment.get(enrollment.id) ?? 0;

    if (done || enrollment.percentComplete >= 100) progressCounts.completed += 1;
    else if (enrollment.percentComplete <= 0) progressCounts.notStarted += 1;
    else if (enrollment.percentComplete <= 25) progressCounts.q1 += 1;
    else if (enrollment.percentComplete <= 50) progressCounts.q2 += 1;
    else if (enrollment.percentComplete <= 75) progressCounts.q3 += 1;
    else progressCounts.q4 += 1;

    const scorePct = scorePercentFor(enrollment);
    if (scorePct !== null) {
      scorePercents.push(scorePct);
      if (scorePct >= 90) scoreCounts.s90 += 1;
      else if (scorePct >= 80) scoreCounts.s80 += 1;
      else if (scorePct >= 60) scoreCounts.s60 += 1;
      else scoreCounts.below60 += 1;
    }
  }

  const certificatesTotal = certificates.length;
  const certificates30d = certificates.filter((cert) => cert.issuedAt >= thirtyDaysAgo).length;
  const completionRatePercent =
    enrollments.length > 0 ? Math.round((completedEnrollmentCount / enrollments.length) * 100) : 0;

  // Cohort / class health cards.
  const allOverdueClassLearners = new Set<string>();
  const cohortClassRefMap = new Map<string, EducatorInstructorClassRef>();

  const cohorts: EducatorCohortHealthRow[] = classes.map((cls) => {
    const classEnrollments: Array<(typeof enrollments)[number]> = [];
    const cohortEnrollmentIds = new Set<string>();
    const cohortActiveLearners = new Set<string>();
    const cohortScores: number[] = [];
    let cohortSeconds30d = 0;

    for (const member of cls.members) {
      for (const entry of cls.courses) {
        const enrollment = enrollmentByUserCourse.get(`${member.userId}:${entry.courseId}`);
        if (enrollment) {
          classEnrollments.push(enrollment);
          cohortEnrollmentIds.add(enrollment.id);
          cohortSeconds30d += seconds30dByEnrollment.get(enrollment.id) ?? 0;
          const sp = scorePercentFor(enrollment);
          if (sp !== null) cohortScores.push(sp);
          if (enrollment.lastActiveAt && enrollment.lastActiveAt >= sevenDaysAgo) {
            cohortActiveLearners.add(member.userId);
          }
        }
      }
    }

    const pastDueModules = cls.dueDates.filter(
      (due) => due.dueAt < now && due.module.chapters.length > 0
    );
    const overdueLearners = new Set<string>();
    if (pastDueModules.length > 0) {
      for (const member of cls.members) {
        for (const due of pastDueModules) {
          const enrollment = enrollmentByUserCourse.get(`${member.userId}:${due.module.courseId}`);
          const completedSet = enrollment ? completedChaptersByEnrollment.get(enrollment.id) : undefined;
          const finishedModule =
            completedSet !== undefined &&
            due.module.chapters.every((chapter) => completedSet.has(chapter.id));
          if (!finishedModule) {
            overdueLearners.add(member.userId);
            allOverdueClassLearners.add(member.userId);
            break;
          }
        }
      }
    }

    const upcoming = cls.dueDates.find((due) => due.dueAt >= now);
    const coverUrl = cls.courses.find((entry) => Boolean(entry.course.coverUrl))?.course.coverUrl ?? null;
    const avgProgressPercent = roundAverage(classEnrollments.map((item) => item.percentComplete));

    cohortClassRefMap.set(cls.id, {
      id: cls.id,
      name: cls.name,
      memberCount: cls.members.length,
      avgProgressPercent,
      overdueCount: overdueLearners.size,
      coverUrl,
    });

    return {
      id: cls.id,
      name: cls.name,
      teacherName: cls.teacher.name ?? cls.teacher.email,
      coverUrl,
      memberCount: cls.members.length,
      courseCount: cls.courses.length,
      avgProgressPercent,
      avgScorePercent: roundAverageOrNull(cohortScores),
      studyHours30d: Math.round((cohortSeconds30d / 3600) * 10) / 10,
      activeLearners7d: cohortActiveLearners.size,
      overdueCount: overdueLearners.size,
      nextDueAt: upcoming ? upcoming.dueAt.toISOString() : null,
      dailyActivity30d: buildDailySeries(now, SERIES_DAYS, dailyActivityRows, enrollmentUserMap, cohortEnrollmentIds),
    };
  });

  // Instructor workload table.
  type InstructorAccumulator = {
    userId: string;
    name: string;
    email: string;
    image: string | null;
    role: "ADMIN" | "MENTOR";
    isMentor: boolean;
    classCount: number;
    learnerIds: Set<string>;
    classLearnerIds: Set<string>;
    classProgressPercents: number[];
    classOverdueLearners: number;
    classes: EducatorInstructorClassRef[];
    enrollmentIds: Set<string>;
    threadIds: Set<string>;
  };

  const instructorMap = new Map<string, InstructorAccumulator>();
  const ensureInstructor = (
    person: { id: string; name: string | null; email: string; image?: string | null },
    role: "ADMIN" | "MENTOR"
  ): InstructorAccumulator => {
    const existing = instructorMap.get(person.id);
    if (existing) {
      if (role === "MENTOR") existing.isMentor = true;
      if (!existing.image && person.image) existing.image = person.image;
      return existing;
    }
    const created: InstructorAccumulator = {
      userId: person.id,
      name: person.name ?? person.email,
      email: person.email,
      image: person.image ?? null,
      role,
      isMentor: role === "MENTOR",
      classCount: 0,
      learnerIds: new Set<string>(),
      classLearnerIds: new Set<string>(),
      classProgressPercents: [],
      classOverdueLearners: 0,
      classes: [],
      enrollmentIds: new Set<string>(),
      threadIds: new Set<string>(),
    };
    instructorMap.set(person.id, created);
    return created;
  };

  for (const staff of staffMembers) {
    ensureInstructor(staff.user, staff.role === "MENTOR" ? "MENTOR" : "ADMIN");
  }

  for (const cls of classes) {
    const acc = ensureInstructor(cls.teacher, "ADMIN");
    acc.classCount += 1;
    const ref = cohortClassRefMap.get(cls.id);
    if (ref) {
      acc.classes.push(ref);
      acc.classOverdueLearners += ref.overdueCount;
    }
    const classCourseIdSet = new Set(cls.courses.map((entry) => entry.courseId));
    const classMemberIdSet = new Set(cls.members.map((member) => member.userId));

    for (const memberId of classMemberIdSet) {
      acc.learnerIds.add(memberId);
      acc.classLearnerIds.add(memberId);
    }

    for (const memberId of classMemberIdSet) {
      for (const courseId of classCourseIdSet) {
        const enrollment = enrollmentByUserCourse.get(`${memberId}:${courseId}`);
        if (enrollment) {
          acc.enrollmentIds.add(enrollment.id);
          acc.classProgressPercents.push(enrollment.percentComplete);
        }
      }
    }

    for (const thread of openThreadsWaiting) {
      if (classCourseIdSet.has(thread.courseId) && classMemberIdSet.has(thread.menteeId)) {
        acc.threadIds.add(thread.id);
      }
    }
  }

  const enrollmentById = new Map(enrollments.map((item) => [item.id, item]));
  for (const course of orgCourses) {
    const acc = instructorMap.get(course.mentorId);
    if (!acc) continue;
    for (const enrollment of enrollments) {
      if (enrollment.courseId === course.id) {
        acc.enrollmentIds.add(enrollment.id);
        if (enrollment.userId) acc.learnerIds.add(enrollment.userId);
      }
    }
    for (const thread of openThreadsWaiting) {
      if (thread.courseId === course.id) {
        acc.threadIds.add(thread.id);
      }
    }
  }

  const instructors: EducatorInstructorWorkloadRow[] = [...instructorMap.values()]
    .map((acc) => {
      let pendingReviews = 0;
      for (const enrollmentId of acc.enrollmentIds) {
        pendingReviews += enrollmentById.get(enrollmentId)?.pendingReviews ?? 0;
      }
      return {
        userId: acc.userId,
        name: acc.name,
        email: acc.email,
        image: acc.image,
        role: acc.role,
        classCount: acc.classCount,
        learnerCount: acc.learnerIds.size,
        classLearnerCount: acc.classLearnerIds.size,
        avgProgressPercent: roundAverage(acc.classProgressPercents),
        overdueCount: acc.classOverdueLearners,
        pendingReviews,
        openHelpThreads: acc.threadIds.size,
        classes: acc.classes,
        include: acc.isMentor || acc.classCount > 0 || pendingReviews > 0 || acc.threadIds.size > 0,
      };
    })
    .filter((row) => row.include)
    .map(({ include: _include, ...row }) => row)
    .sort(
      (a, b) =>
        b.pendingReviews + b.openHelpThreads - (a.pendingReviews + a.openHelpThreads) ||
        b.classCount - a.classCount ||
        a.name.localeCompare(b.name)
    );

  // Top courses snapshot.
  const certificatesByCourse = new Map<string, number>();
  for (const cert of certificates) {
    certificatesByCourse.set(cert.courseId, (certificatesByCourse.get(cert.courseId) ?? 0) + 1);
  }

  const enrollmentsByCourse = new Map<string, Array<(typeof enrollments)[number]>>();
  for (const enrollment of enrollments) {
    const list = enrollmentsByCourse.get(enrollment.courseId);
    if (list) list.push(enrollment);
    else enrollmentsByCourse.set(enrollment.courseId, [enrollment]);
  }

  const courses: EducatorCourseSnapshotRow[] = [...courseMap.values()]
    .map((course) => {
      const courseEnrollments = enrollmentsByCourse.get(course.id) ?? [];
      const completedCount = courseEnrollments.filter(isCompletedEnrollment).length;
      const courseScores = courseEnrollments
        .map(scorePercentFor)
        .filter((value): value is number => value !== null);
      const courseSeconds30d = courseEnrollments.reduce(
        (sum, e) => sum + (seconds30dByEnrollment.get(e.id) ?? 0),
        0
      );
      return {
        id: course.id,
        slug: course.slug,
        title: course.title,
        coverUrl: course.coverUrl,
        enrolledCount: courseEnrollments.length,
        completedCount,
        avgProgressPercent: roundAverage(courseEnrollments.map((item) => item.percentComplete)),
        avgScorePercent: roundAverageOrNull(courseScores),
        studyHours30d: Math.round((courseSeconds30d / 3600) * 10) / 10,
        certificatesCount: certificatesByCourse.get(course.id) ?? 0,
      };
    })
    .sort((a, b) => b.enrolledCount - a.enrolledCount || a.title.localeCompare(b.title))
    .slice(0, 10);

  const progressDistribution: EducatorDistributionBucket[] = [
    { label: "Not started", count: progressCounts.notStarted },
    { label: "1–25%", count: progressCounts.q1 },
    { label: "26–50%", count: progressCounts.q2 },
    { label: "51–75%", count: progressCounts.q3 },
    { label: "76–99%", count: progressCounts.q4 },
    { label: "Completed", count: progressCounts.completed },
  ];

  const scoreDistribution: EducatorDistributionBucket[] = [
    { label: "90–100%", count: scoreCounts.s90 },
    { label: "80–89%", count: scoreCounts.s80 },
    { label: "60–79%", count: scoreCounts.s60 },
    { label: "Below 60%", count: scoreCounts.below60 },
  ];

  return {
    organizationId: organization.id,
    organizationName: organization.name,
    generatedAt: now.toISOString(),
    kpis: {
      activeCohorts: classes.length,
      totalLearners: allLearnerIds.size,
      activeLearners7d: activeLearnerIds.size,
      completionRatePercent,
      certificatesTotal,
      certificates30d,
      pendingReviews: totalPendingReviews,
      openHelpThreads: openThreadsWaiting.length,
    },
    instructors,
    cohorts,
    courses,
    analytics: {
      summary: {
        avgScorePercent: roundAverageOrNull(scorePercents),
        studyMinutes7d: Math.round(studySeconds7d / 60),
        studyMinutes30d: Math.round(studySeconds30d / 60),
        classLearners: classMemberIds.size,
        classActiveLearners7d: classActiveLearnerIds.size,
        overdueLearners: allOverdueClassLearners.size,
        totalEnrollments: enrollments.length,
        completedEnrollments: completedEnrollmentCount,
      },
      dailyActivity30d: buildDailySeries(now, SERIES_DAYS, dailyActivityRows, enrollmentUserMap),
      progressDistribution,
      scoreDistribution,
    },
  };
}

function classMemberPairsHas(pairs: Set<string>, userId: string, courseId: string): boolean {
  return pairs.has(`${userId}:${courseId}`);
}
