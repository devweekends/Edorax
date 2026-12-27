import type { AllMenteesView, CourseMenteesView, MenteeEvaluation, MenteeListPage, MenteeRosterItem } from "../../shared/api/teach.js";
import { prisma } from "../../db/prisma.js";
import { NotFoundError } from "../../utils/errors.js";
import type { SessionUser } from "../../types/auth.js";
import { inviteAcceptUrl } from "../email/send.js";
import { mentoredCoursesWhere, requireCourseLearnerScopeBySlug } from "./access.js";
import { loadMenteeEvaluation } from "./evaluation/load-mentee-evaluation.js";
import { average } from "./helpers.js";
import { buildMenteeList } from "./mentee-list.js";
import { ROSTER_COURSE_SELECT, chapterCounter, loadRosterRows, toRosterCourse } from "./roster.js";

// Cohort roster for one course, and every learner across an instructor's courses. Both read the
// same roster rows (roster.ts). With a list query (filters, sort, page) they also return one page
// of people (mentee-list.ts); without one they answer as they always did.

export async function loadCourseMentees(user: SessionUser, courseSlug: string, list?: MenteeListPage["query"]): Promise<CourseMenteesView> {
  const owned = await requireCourseLearnerScopeBySlug(user, courseSlug);
  const now = Date.now();

  const course = await prisma.course.findUniqueOrThrow({
    where: { id: owned.id },
    select: {
      ...ROSTER_COURSE_SELECT,
      status: true,
      invites: {
        where: { acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: "desc" },
        select: { id: true, token: true, email: true, createdAt: true },
      },
    },
  });
  const rosterCourse = toRosterCourse(course);
  const [allMentees, countChapters] = await Promise.all([
    loadRosterRows([rosterCourse], { now }),
    chapterCounter([rosterCourse], []),
  ]);
  // An organization mentor sees only their own class learners, and no invite tokens.
  // Organization admins and personal course owners see the full roster.
  let mentees = allMentees;
  let hideInvites = false;
  if (owned.organizationId) {
    const member = await prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: owned.organizationId, userId: user.id } },
      select: { role: true },
    });
    if (member?.role === "MENTOR") {
      hideInvites = true;
      const classes = await prisma.teachingClass.findMany({
        where: { organizationId: owned.organizationId, teacherId: user.id, archivedAt: null, courses: { some: { courseId: owned.id } } },
        select: { members: { select: { userId: true } } },
      });
      const ownLearners = new Set(classes.flatMap((cls) => cls.members.map((row) => row.userId)));
      mentees = allMentees.filter((mentee) => ownLearners.has(mentee.userId));
    }
  }
  const linkInvite = hideInvites ? null : course.invites.find((invite) => invite.email === null) ?? null;

  const view: CourseMenteesView = {
    course: { id: course.id, slug: course.slug, title: course.title, status: course.status, chapterCount: countChapters(rosterCourse, null, null) },
    linkInvite: linkInvite ? { id: linkInvite.id, token: linkInvite.token, url: inviteAcceptUrl(linkInvite.token) } : null,
    pendingEmailInvites: hideInvites ? [] : course.invites.flatMap((invite) =>
      invite.email ? [{ id: invite.id, email: invite.email, createdAt: invite.createdAt.toISOString() }] : []
    ),
    mentees,
    attentionMentees: mentees.filter((mentee) => mentee.attention.length > 0),
    summary: summarize(mentees),
  };
  return list ? withList(view, mentees, list, now) : view;
}

/** Narrows a view to one page: the summary stays whole-cohort, the rows become the page's rows. */
function withList<T extends { mentees: MenteeRosterItem[]; attentionMentees: MenteeRosterItem[] }>(
  view: T,
  rows: MenteeRosterItem[],
  query: MenteeListPage["query"],
  now: number,
): T {
  const needle = query.q?.toLowerCase();
  const searched = needle
    ? rows.filter((row) => row.name.toLowerCase().includes(needle) || (row.email ?? "").toLowerCase().includes(needle))
    : rows;
  const list = buildMenteeList(searched, query, now);
  const pageRows = list.people.flatMap((person) => person.enrollments);
  return { ...view, mentees: pageRows, attentionMentees: pageRows.filter((row) => row.attention.length > 0), list };
}

function summarize(mentees: MenteeRosterItem[]): CourseMenteesView["summary"] {
  return {
    total: mentees.length,
    active: mentees.filter((mentee) => mentee.activityState === "recent").length,
    averageCompletion: average(mentees.map((mentee) => mentee.percentComplete)),
    completed: mentees.filter((mentee) => mentee.progressState === "completed").length,
    pendingReviews: mentees.reduce((sum, mentee) => sum + mentee.pendingReviews, 0),
    openHelpRequests: mentees.reduce((sum, mentee) => sum + mentee.openHelpRequests, 0),
    inactive: mentees.filter((mentee) => mentee.activityState === "inactive" && mentee.status === "IN_PROGRESS").length,
  };
}

/**
 * Every learner across the courses this instructor runs, newest activity first. With a list
 * query, one page of people sorted and filtered on the server.
 */
export async function loadAllMentees(
  user: SessionUser,
  courseId?: string | null,
  learnerId?: string | null,
  list?: MenteeListPage["query"],
): Promise<AllMenteesView> {
  const now = Date.now();
  const courses = await prisma.course.findMany({
    // With a learner filter, only load the courses that learner is enrolled in.
    where: learnerId ? { AND: [mentoredCoursesWhere(user), { enrollments: { some: { userId: learnerId } } }] } : mentoredCoursesWhere(user),
    orderBy: { title: "asc" },
    select: ROSTER_COURSE_SELECT,
  });
  const selected = courseId ? courses.filter((course) => course.id === courseId) : courses;

  const mentees = await loadRosterRows(selected.map(toRosterCourse), { learnerId, withCourse: true, now });
  mentees.sort((a, b) => (b.lastActiveAt ?? "").localeCompare(a.lastActiveAt ?? ""));

  const view: AllMenteesView = {
    courses: courses.map((course) => ({ id: course.id, slug: course.slug, title: course.title })),
    courseId: courseId && selected.length ? courseId : null,
    learnerCount: new Set(mentees.map((mentee) => mentee.userId)).size,
    mentees,
    attentionMentees: mentees.filter((mentee) => mentee.attention.length > 0),
    summary: summarize(mentees),
  };
  return list ? withList(view, mentees, list, now) : view;
}

/** One learner's full evaluation page; 404 unless the enrollment belongs to this course. */
export async function loadMenteeEvaluationForCourse(user: SessionUser, courseSlug: string, enrollmentId: string): Promise<MenteeEvaluation> {
  const enrollment = await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: { userId: true } });
  const course = await requireCourseLearnerScopeBySlug(user, courseSlug, enrollment?.userId ?? undefined);
  const evaluation = await loadMenteeEvaluation({ course: { id: course.id, slug: course.slug, title: course.title }, enrollmentId });
  if (!evaluation) throw new NotFoundError("Enrollment not found");
  return evaluation;
}
