import { prisma } from "../../db/prisma.js";
import type {
  LearnerOrganizationTraining,
  LearnerOrgTrainingView,
  OrgTrainingClass,
  OrgTrainingCourse,
  OrgTrainingDueDate,
} from "../../shared/api/learner-org-training.js";
import type { OrganizationRole, OrganizationType } from "../../shared/api/organizations.js";
import { resolveCourseFamily } from "../../shared/lib/course-tracks.js";
import {
  applyModuleVersions,
  cleanChapterSlug,
  readModuleVersionChoices,
  readReleaseContent,
  variantForRelease,
  type ReleaseContent,
  type ReleaseModule,
} from "../courses/releases.js";
import { CONFIRMED_ENROLLMENT_WHERE } from "../enrollment/lifecycle.js";

const DUE_SOON_WINDOW_MS = 72 * 60 * 60 * 1000;

type CourseRef = {
  id: string;
  slug: string;
  title: string;
  coverUrl?: string | null;
  activeReleaseId?: string | null;
  familySlug?: string | null;
  variantFamily?: unknown;
};

type OrgRef = { id: string; name: string; slug: string; type: OrganizationType };

export type DueDateModuleInput = {
  id: string;
  contentKey: string | null;
  title: string;
  courseId: string;
  archivedAt: Date | null;
};

export type CourseReleaseMeta = {
  id: string;
  activeReleaseId: string | null;
  familySlug: string | null;
  variantFamily: unknown;
};

export type EnrollmentReleaseMeta = {
  courseId: string;
  releaseId: string | null;
  variantSlug: string | null;
  moduleVersions: unknown;
};

type CompletedChapterSet = {
  ids: Set<string>;
  keys: Set<string>;
  slugs: Set<string>;
};

export type ResolvedDueModuleStatus = {
  title: string;
  done: boolean;
};

function isConfirmedEnrollment(row: {
  lifecycle: string;
  payment: { status: string } | null;
}) {
  if (row.lifecycle !== "ACTIVE" && row.lifecycle !== "COMPLETED") return false;
  return !row.payment || row.payment.status === "SUCCEEDED";
}

/**
 * Resolves module completion for class due dates in a release-aware way (Decision 30).
 * Matches due-date modules against the learner's active release/variant/module version
 * by module id first, then by stable contentKey, and checks chapter completion by
 * chapter id, contentKey, or clean slug.
 */
export async function buildLearnerModuleCompletionResolver(params: {
  userId: string;
  courses: CourseReleaseMeta[];
  enrollments: EnrollmentReleaseMeta[];
  dueModules: DueDateModuleInput[];
}): Promise<(dueModule: DueDateModuleInput) => ResolvedDueModuleStatus | null> {
  const { userId, courses, enrollments, dueModules } = params;
  if (dueModules.length === 0) {
    return () => null;
  }

  const courseById = new Map(courses.map((c) => [c.id, c]));
  const enrollmentByCourse = new Map(enrollments.map((e) => [e.courseId, e]));
  const dueCourseIds = [...new Set(dueModules.map((m) => m.courseId))];
  const dueModuleIds = [...new Set(dueModules.map((m) => m.id))];

  const releaseIds = [
    ...new Set(
      dueCourseIds
        .map((courseId) => enrollmentByCourse.get(courseId)?.releaseId ?? courseById.get(courseId)?.activeReleaseId ?? null)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  const [releases, liveChapters, completedProgress] = await Promise.all([
    releaseIds.length > 0
      ? prisma.courseRelease.findMany({
          where: { id: { in: releaseIds } },
          select: { id: true, content: true },
        })
      : [],
    prisma.chapter.findMany({
      where: { moduleId: { in: dueModuleIds }, archivedAt: null, publishedAt: { not: null } },
      select: { id: true, moduleId: true, contentKey: true, slug: true },
    }),
    prisma.chapterProgress.findMany({
      where: {
        status: "COMPLETED",
        enrollment: { userId, courseId: { in: dueCourseIds }, ...CONFIRMED_ENROLLMENT_WHERE },
      },
      select: {
        chapterId: true,
        enrollment: { select: { courseId: true } },
        chapter: { select: { contentKey: true, slug: true } },
      },
    }),
  ]);

  const releaseContentMap = new Map<string, ReleaseContent>(
    releases.map((r) => [r.id, readReleaseContent(r.content)])
  );

  const liveChaptersByModule = new Map<string, Array<{ id: string; contentKey: string | null; slug: string }>>();
  for (const ch of liveChapters) {
    if (!ch.moduleId) continue;
    const list = liveChaptersByModule.get(ch.moduleId) ?? [];
    list.push({ id: ch.id, contentKey: ch.contentKey, slug: ch.slug });
    liveChaptersByModule.set(ch.moduleId, list);
  }

  const completedByCourse = new Map<string, CompletedChapterSet>();
  for (const item of completedProgress) {
    const courseId = item.enrollment.courseId;
    let set = completedByCourse.get(courseId);
    if (!set) {
      set = { ids: new Set(), keys: new Set(), slugs: new Set() };
      completedByCourse.set(courseId, set);
    }
    set.ids.add(item.chapterId);
    if (item.chapter.contentKey) set.keys.add(item.chapter.contentKey);
    set.slugs.add(cleanChapterSlug(item.chapter.slug));
  }

  const resolvedModulesByCourse = new Map<string, ReleaseModule[] | null>();
  for (const courseId of dueCourseIds) {
    const course = courseById.get(courseId);
    const enrollment = enrollmentByCourse.get(courseId);
    const releaseId = enrollment?.releaseId ?? course?.activeReleaseId ?? null;
    const content = releaseId ? releaseContentMap.get(releaseId) : undefined;
    if (!content?.variants) {
      resolvedModulesByCourse.set(courseId, null);
      continue;
    }
    const family = course ? resolveCourseFamily(course.familySlug, course.variantFamily) : null;
    const variantKey = variantForRelease(family, enrollment?.variantSlug ?? null);
    const rawModules =
      content.variants[variantKey] ?? content.variants.default ?? Object.values(content.variants)[0];
    if (!rawModules) {
      resolvedModulesByCourse.set(courseId, null);
      continue;
    }
    resolvedModulesByCourse.set(
      courseId,
      applyModuleVersions(rawModules, readModuleVersionChoices(enrollment?.moduleVersions))
    );
  }

  const isChapterCompleted = (
    courseId: string,
    chapter: { id: string; key?: string | null; contentKey?: string | null; slug: string }
  ) => {
    const completed = completedByCourse.get(courseId);
    if (!completed) return false;
    if (completed.ids.has(chapter.id)) return true;
    const key = chapter.key ?? chapter.contentKey ?? null;
    if (key && completed.keys.has(key)) return true;
    return completed.slugs.has(cleanChapterSlug(chapter.slug));
  };

  return (dueModule: DueDateModuleInput): ResolvedDueModuleStatus | null => {
    const releaseModules = resolvedModulesByCourse.get(dueModule.courseId);
    if (releaseModules) {
      const matched =
        releaseModules.find((m) => m.id === dueModule.id) ??
        (dueModule.contentKey ? releaseModules.find((m) => m.key === dueModule.contentKey) : undefined);

      if (matched) {
        const done =
          matched.chapters.length > 0 &&
          matched.chapters.every((ch) => isChapterCompleted(dueModule.courseId, ch));
        return { title: matched.title, done };
      }

      if (dueModule.archivedAt !== null) {
        return null;
      }
    }

    if (dueModule.archivedAt !== null) {
      return null;
    }

    const chapters = liveChaptersByModule.get(dueModule.id) ?? [];
    const done =
      chapters.length > 0 && chapters.every((ch) => isChapterCompleted(dueModule.courseId, ch));
    return { title: dueModule.title, done };
  };
}

function pickNextUpcoming(dueDates: OrgTrainingDueDate[]): OrgTrainingDueDate | null {
  let best: OrgTrainingDueDate | null = null;
  for (const due of dueDates) {
    if (due.done || due.overdue) continue;
    if (!best || new Date(due.dueAt).getTime() < new Date(best.dueAt).getTime()) {
      best = due;
    }
  }
  return best;
}

function pickBestResumeCourse(courses: OrgTrainingCourse[]): OrgTrainingCourse | null {
  if (courses.length === 0) return null;
  const withOverdue = courses.find((c) => !c.completed && c.overdueCount > 0);
  if (withOverdue) return withOverdue;

  const withUpcoming = courses
    .filter((c) => !c.completed && c.nextDueAt !== null)
    .sort((a, b) => new Date(a.nextDueAt!).getTime() - new Date(b.nextDueAt!).getTime())[0];
  if (withUpcoming) return withUpcoming;

  const incomplete = courses.find((c) => !c.completed);
  return incomplete ?? courses[0] ?? null;
}

export async function loadLearnerOrgTraining(userId: string): Promise<LearnerOrgTrainingView> {
  const nowMs = Date.now();

  const [memberships, classMemberships, seatAssignments, orgEnrollments] = await Promise.all([
    prisma.organizationMember.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: {
        role: true,
        organization: { select: { id: true, name: true, slug: true, type: true } },
      },
    }),
    prisma.teachingClassMember.findMany({
      where: { userId, class: { archivedAt: null, organizationId: { not: null } } },
      orderBy: { joinedAt: "desc" },
      select: {
        class: {
          select: {
            id: true,
            name: true,
            organizationId: true,
            startsAt: true,
            endsAt: true,
            organization: { select: { id: true, name: true, slug: true, type: true } },
            teacher: { select: { name: true, image: true } },
            courses: {
              orderBy: { order: "asc" },
              select: {
                course: {
                  select: {
                    id: true,
                    slug: true,
                    title: true,
                    coverUrl: true,
                    status: true,
                    activeReleaseId: true,
                    familySlug: true,
                    variantFamily: true,
                  },
                },
              },
            },
            dueDates: {
              orderBy: { dueAt: "asc" },
              select: {
                dueAt: true,
                module: {
                  select: {
                    id: true,
                    contentKey: true,
                    title: true,
                    courseId: true,
                    archivedAt: true,
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.organizationSeatAssignment.findMany({
      where: { userId },
      select: {
        organizationId: true,
        organization: { select: { id: true, name: true, slug: true, type: true } },
        course: { select: { id: true, slug: true, title: true, coverUrl: true, status: true } },
      },
    }),
    prisma.enrollment.findMany({
      where: { userId, organizationId: { not: null } },
      select: {
        courseId: true,
        organizationId: true,
        lifecycle: true,
        status: true,
        percentComplete: true,
        payment: { select: { status: true } },
        organization: { select: { id: true, name: true, slug: true, type: true } },
        course: { select: { id: true, slug: true, title: true, coverUrl: true, status: true } },
      },
    }),
  ]);

  const orgMap = new Map<string, { org: OrgRef; role: OrganizationRole }>();
  for (const m of memberships) {
    orgMap.set(m.organization.id, { org: m.organization, role: m.role });
  }
  for (const cm of classMemberships) {
    if (cm.class.organization && !orgMap.has(cm.class.organization.id)) {
      orgMap.set(cm.class.organization.id, { org: cm.class.organization, role: "LEARNER" });
    }
  }
  for (const sa of seatAssignments) {
    if (!orgMap.has(sa.organization.id)) {
      orgMap.set(sa.organization.id, { org: sa.organization, role: "LEARNER" });
    }
  }
  for (const enr of orgEnrollments) {
    if (enr.organization && isConfirmedEnrollment(enr) && !orgMap.has(enr.organization.id)) {
      orgMap.set(enr.organization.id, { org: enr.organization, role: "LEARNER" });
    }
  }

  if (orgMap.size === 0) {
    return { organizations: [] };
  }

  const allCourseIds = new Set<string>();
  const releaseCoursesById = new Map<string, CourseReleaseMeta>();
  for (const cm of classMemberships) {
    for (const cc of cm.class.courses) {
      if (cc.course.status === "PUBLISHED") {
        allCourseIds.add(cc.course.id);
        releaseCoursesById.set(cc.course.id, {
          id: cc.course.id,
          activeReleaseId: cc.course.activeReleaseId,
          familySlug: cc.course.familySlug,
          variantFamily: cc.course.variantFamily,
        });
      }
    }
  }
  for (const sa of seatAssignments) {
    if (sa.course.status === "PUBLISHED") allCourseIds.add(sa.course.id);
  }
  for (const enr of orgEnrollments) {
    if (enr.course.status === "PUBLISHED") allCourseIds.add(enr.courseId);
  }

  const enrollments =
    allCourseIds.size > 0
      ? await prisma.enrollment.findMany({
          where: { userId, courseId: { in: [...allCourseIds] } },
          select: {
            courseId: true,
            lifecycle: true,
            status: true,
            percentComplete: true,
            releaseId: true,
            variantSlug: true,
            moduleVersions: true,
            payment: { select: { status: true } },
          },
        })
      : [];

  const enrollmentByCourse = new Map(enrollments.map((e) => [e.courseId, e]));
  const confirmedEnrollments = enrollments.filter(isConfirmedEnrollment);
  const dueModules = classMemberships.flatMap((cm) => cm.class.dueDates.map((d) => d.module));

  const resolveDueModule = await buildLearnerModuleCompletionResolver({
    userId,
    courses: [...releaseCoursesById.values()],
    enrollments: confirmedEnrollments,
    dueModules,
  });

  const buildCourse = (course: CourseRef, dueDates: OrgTrainingDueDate[]): OrgTrainingCourse => {
    const enr = enrollmentByCourse.get(course.id);
    const confirmed = enr ? isConfirmedEnrollment(enr) : false;
    const completed = confirmed && (enr?.status === "COMPLETED" || enr?.lifecycle === "COMPLETED");
    const percentComplete = confirmed ? enr?.percentComplete ?? 0 : 0;
    const overdueCount = dueDates.filter((d) => d.overdue).length;
    const dueSoonCount = dueDates.filter((d) => d.dueSoon).length;
    const nextUpcoming = pickNextUpcoming(dueDates);
    return {
      id: course.id,
      slug: course.slug,
      title: course.title,
      coverUrl: course.coverUrl ?? null,
      percentComplete,
      completed,
      overdueCount,
      dueSoonCount,
      nextDueAt: nextUpcoming?.dueAt ?? null,
      nextDueTitle: nextUpcoming?.title ?? null,
      dueDates,
      resumeHref: confirmed ? `/courses/${course.slug}` : `/catalog/${course.slug}`,
    };
  };

  const organizations: LearnerOrganizationTraining[] = [];

  for (const [orgId, { org, role }] of orgMap.entries()) {
    const orgClasses: OrgTrainingClass[] = [];
    const classCourseIds = new Set<string>();

    for (const { class: row } of classMemberships) {
      if (row.organizationId !== orgId) continue;
      const courses: OrgTrainingCourse[] = [];
      for (const { course } of row.courses) {
        if (course.status !== "PUBLISHED") continue;
        classCourseIds.add(course.id);
        const courseDueDates: OrgTrainingDueDate[] = [];
        for (const d of row.dueDates) {
          if (d.module.courseId !== course.id) continue;
          const resolved = resolveDueModule(d.module);
          if (!resolved) continue;
          const dueAtMs = d.dueAt.getTime();
          const overdue = !resolved.done && dueAtMs < nowMs;
          const dueSoon = !resolved.done && !overdue && dueAtMs - nowMs <= DUE_SOON_WINDOW_MS;
          courseDueDates.push({
            moduleId: d.module.id,
            title: resolved.title,
            dueAt: d.dueAt.toISOString(),
            done: resolved.done,
            overdue,
            dueSoon,
          });
        }
        courses.push(buildCourse(course, courseDueDates));
      }

      const allClassDues = courses.flatMap((c) => c.dueDates);
      const nextClassDue = pickNextUpcoming(allClassDues);
      orgClasses.push({
        id: row.id,
        name: row.name,
        teacherName: row.teacher.name,
        teacherImage: row.teacher.image ?? null,
        startsAt: row.startsAt?.toISOString() ?? null,
        endsAt: row.endsAt?.toISOString() ?? null,
        overdueCount: allClassDues.filter((d) => d.overdue).length,
        dueSoonCount: allClassDues.filter((d) => d.dueSoon).length,
        nextDueAt: nextClassDue?.dueAt ?? null,
        courses,
      });
    }

    const directCourseMap = new Map<string, CourseRef>();
    for (const sa of seatAssignments) {
      if (sa.organizationId !== orgId || sa.course.status !== "PUBLISHED") continue;
      if (!classCourseIds.has(sa.course.id)) directCourseMap.set(sa.course.id, sa.course);
    }
    for (const enr of orgEnrollments) {
      if (enr.organizationId !== orgId || !isConfirmedEnrollment(enr) || enr.course.status !== "PUBLISHED") continue;
      if (!classCourseIds.has(enr.course.id)) directCourseMap.set(enr.course.id, enr.course);
    }
    const directCourses = [...directCourseMap.values()].map((c) => buildCourse(c, []));

    const uniqueCourses = new Map<string, OrgTrainingCourse>();
    for (const cls of orgClasses) {
      for (const c of cls.courses) {
        const existing = uniqueCourses.get(c.id);
        if (!existing) {
          uniqueCourses.set(c.id, c);
        } else {
          const mergedDueDates = [...existing.dueDates, ...c.dueDates];
          const nextDue = pickNextUpcoming(mergedDueDates);
          uniqueCourses.set(c.id, {
            ...existing,
            overdueCount: existing.overdueCount + c.overdueCount,
            dueSoonCount: existing.dueSoonCount + c.dueSoonCount,
            nextDueAt: nextDue?.dueAt ?? null,
            nextDueTitle: nextDue?.title ?? null,
            dueDates: mergedDueDates,
          });
        }
      }
    }
    for (const c of directCourses) {
      if (!uniqueCourses.has(c.id)) uniqueCourses.set(c.id, c);
    }

    const allOrgCourses = [...uniqueCourses.values()];
    const completionPercent =
      allOrgCourses.length > 0
        ? Math.round(allOrgCourses.reduce((sum, c) => sum + c.percentComplete, 0) / allOrgCourses.length)
        : 0;
    const allDueDates = orgClasses.flatMap((cls) => cls.courses.flatMap((c) => c.dueDates));
    const overdueCount = allDueDates.filter((d) => d.overdue).length;
    const dueSoonCount = allDueDates.filter((d) => d.dueSoon).length;
    const nextDue = pickNextUpcoming(allDueDates);
    const resumeCourse = pickBestResumeCourse(allOrgCourses);

    organizations.push({
      id: org.id,
      name: org.name,
      slug: org.slug,
      type: org.type,
      role,
      completionPercent,
      overdueCount,
      dueSoonCount,
      nextDueAt: nextDue?.dueAt ?? null,
      nextDueTitle: nextDue?.title ?? null,
      resumeHref: resumeCourse?.resumeHref ?? null,
      classes: orgClasses,
      directCourses,
    });
  }

  return { organizations };
}
