import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, CircleHelp, Mail, MessageSquareText } from "lucide-react";
import type { AllMenteesView, MentorHelpInboxView, ReviewQueueView } from "@/shared/api/teach";
import type { LearnerMonitorView } from "@/shared/api/teach-learner-monitor";
import type { OrganizationDetail } from "@/shared/api/organizations";
import { requireTeachSurface } from "@/server/auth/guards";
import { serverApiFetch } from "@/lib/api-server";
import { MessageLearnerButton } from "@/components/teach/message-learner-dialog";
import { KudosButton } from "@/components/teach/kudos-dialog";
import { LearnerMonitorPanel, QuickNudgeButton } from "@/components/teach/mentees/learner-monitor-panel";
import { formatStudyAmount } from "@/lib/format-study-duration";

// One learner across every course you teach: visual summary rings, 14-day study chart,
// stuck areas, deadlines, activity timeline, and per-course progress.

function Bar({ percent }: { percent: number }) {
  return (
    <span className="block h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
    </span>
  );
}

function SummaryRing({
  percent,
  label,
  strokeClass = "stroke-primary",
}: {
  percent: number | null;
  label: string;
  strokeClass?: string;
}) {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;

  return (
    <div className="relative grid size-14 shrink-0 place-items-center" aria-hidden>
      <svg className="size-14 -rotate-90" viewBox="0 0 56 56">
        <circle cx="28" cy="28" r={radius} className="stroke-muted" strokeWidth="5" fill="none" />
        {percent !== null && clamped > 0 ? (
          <circle
            cx="28"
            cy="28"
            r={radius}
            className={strokeClass}
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${dash} ${circumference}`}
          />
        ) : null}
      </svg>
      <span className="absolute text-xs font-semibold tabular-nums text-foreground">{label}</span>
    </div>
  );
}

function heatShade(seconds: number, maxSeconds: number): string {
  if (seconds <= 0) return "bg-muted";
  const ratio = seconds / Math.max(1, maxSeconds);
  if (ratio >= 0.75) return "bg-primary";
  if (ratio >= 0.45) return "bg-primary/70";
  if (ratio >= 0.2) return "bg-primary/45";
  return "bg-primary/25";
}

export default async function LearnerAcrossCoursesPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ orgId?: string }>;
}) {
  const [{ userId }, { orgId }] = await Promise.all([params, searchParams]);
  await requireTeachSurface();
  const id = encodeURIComponent(userId);
  const [view, queue, inbox, monitor, org] = await Promise.all([
    serverApiFetch<AllMenteesView>(`/api/v1/teach/mentees?learnerId=${id}`),
    serverApiFetch<ReviewQueueView>(`/api/v1/teach/review?learnerId=${id}`).catch(() => null),
    serverApiFetch<MentorHelpInboxView>(`/api/v1/teach/help/threads?learnerId=${id}&status=open`).catch(() => null),
    serverApiFetch<LearnerMonitorView>(`/api/v1/teach/learners/${id}/monitor`).catch(() => null),
    orgId
      ? serverApiFetch<OrganizationDetail>(`/api/v1/organizations/${encodeURIComponent(orgId)}`).catch(() => null)
      : Promise.resolve(null),
  ]);
  const orgCourseIds = new Set(
    org ? org.classes.flatMap((c) => c.courses.map((course) => course.id)) : [],
  );
  const allCourses = view.mentees.filter((item) => item.userId === userId);
  const courses =
    org && orgCourseIds.size > 0
      ? allCourses.filter((item) => item.course && orgCourseIds.has(item.course.id))
      : allCourses;
  const visibleCourses = courses.length > 0 ? courses : allCourses;
  if (visibleCourses.length === 0) notFound();

  const person = visibleCourses[0]!;
  const answers = queue?.items ?? [];
  const questions = (inbox?.threads ?? []).filter((thread) => thread.status === "OPEN");
  const average = Math.round(visibleCourses.reduce((sum, item) => sum + item.percentComplete, 0) / visibleCourses.length);
  const totalChaptersDone = visibleCourses.reduce((sum, item) => sum + item.chaptersCompleted, 0);
  const totalChapters = visibleCourses.reduce((sum, item) => sum + item.chapterCount, 0);
  const totalScore = visibleCourses.reduce((sum, item) => sum + item.score, 0);
  const totalMaxScore = visibleCourses.reduce((sum, item) => sum + item.maxScore, 0);
  const scorePct = totalMaxScore > 0 ? Math.round((totalScore / totalMaxScore) * 100) : null;
  const scoreStroke =
    scorePct === null
      ? "stroke-muted"
      : scorePct >= 50
        ? "stroke-primary"
        : "stroke-destructive";

  const waitingCount = answers.length + questions.length;
  const overdueCount = monitor?.summary.overdueDeadlines ?? 0;
  const upcomingCount = monitor?.summary.upcomingDeadlines ?? 0;
  const stuckCount = monitor?.summary.weakAreasCount ?? 0;
  const hasAnyAlerts = waitingCount + overdueCount + stuckCount > 0;

  const backHref = org ? `/organizations/${encodeURIComponent(org.id)}?tab=people` : "/learners";
  const backLabel = org ? `Back to ${org.name}` : "All learners";
  const orgRoleBadge = org
    ? org.type === "COMPANY"
      ? `${org.name} · Employee`
      : `${org.name} · Student`
    : null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href={backHref} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden /> {backLabel}
          </Link>
          {org ? (
            <div className="flex items-center gap-3 text-xs">
              <Link href={`/organizations/${encodeURIComponent(org.id)}?tab=monitoring`} className="font-medium text-muted-foreground hover:text-foreground">
                Org monitoring
              </Link>
              <Link href={`/organizations/${encodeURIComponent(org.id)}?tab=reports`} className="font-medium text-muted-foreground hover:text-foreground">
                Org reports
              </Link>
            </div>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {orgRoleBadge ? (
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">{orgRoleBadge}</p>
            ) : null}
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{person.name}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{person.email ?? "No email"}</p>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <MessageLearnerButton
              recipients={visibleCourses.map((item) => ({ enrollmentId: item.id, name: item.name, courseTitle: item.course?.title ?? "Course" }))}
              label="Message"
              variant="default"
              className="h-9 rounded-lg border px-3 text-sm font-medium"
            />
            {monitor ? (
              <QuickNudgeButton
                learnerName={monitor.learner.name}
                hasEmail={Boolean(monitor.learner.email)}
                enrollments={monitor.enrollments}
              />
            ) : null}
            <KudosButton
              recipients={[{ enrollmentId: person.id, name: person.name, courseTitle: person.course?.title ?? "Course" }]}
              className="h-9 rounded-lg border border-border bg-card px-3 text-sm font-medium hover:bg-muted/60"
            />
            {person.email ? (
              <a href={`mailto:${person.email}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted/60">
                <Mail className="size-4 text-muted-foreground" aria-hidden /> Email
              </a>
            ) : null}
          </div>
        </div>
      </div>

      {/* Four honest visual summary cards */}
      <section aria-label="Summary" className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
        {/* 1. Completion ring */}
        <div className="flex items-center gap-3.5 bg-card p-4">
          <SummaryRing percent={average} label={`${average}%`} strokeClass="stroke-primary" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Progress</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
              {totalChaptersDone} of {totalChapters} chapters
            </p>
            <p className="text-xs text-muted-foreground">
              {visibleCourses.length} {visibleCourses.length === 1 ? "course" : "courses"}
            </p>
          </div>
        </div>

        {/* 2. 14-day study rhythm heatmap */}
        <div className="flex flex-col justify-center bg-card p-4">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">14-day study</p>
            <p className="text-sm font-semibold tabular-nums text-foreground">
              {monitor ? formatStudyAmount(monitor.studySeries.totalSeconds) : "0m"}
            </p>
          </div>
          {monitor ? (
            <>
              <div className="mt-2 grid grid-cols-14 gap-1" aria-hidden>
                {monitor.studySeries.days.map((entry) => (
                  <span
                    key={entry.day}
                    className={`h-2.5 rounded-xs ${heatShade(entry.activeSeconds, monitor.studySeries.maxDaySeconds)}`}
                  />
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{monitor.summary.activeDays14d} of 14 days active</p>
            </>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">No study log yet</p>
          )}
        </div>

        {/* 3. Assessment score ring */}
        <div className="flex items-center gap-3.5 bg-card p-4">
          <SummaryRing percent={scorePct} label={scorePct !== null ? `${scorePct}%` : "N/A"} strokeClass={scoreStroke} />
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Score</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
              {totalMaxScore > 0 ? `${totalScore} / ${totalMaxScore} pts` : "Not graded yet"}
            </p>
            <p className="text-xs text-muted-foreground">Across graded work</p>
          </div>
        </div>

        {/* 4. Deadlines & alerts (honest status bullets, no fake 100% bar) */}
        <div className="flex flex-col justify-center bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Status &amp; alerts</p>
          {!hasAnyAlerts ? (
            <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-ok">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              On track
            </p>
          ) : (
            <ul className="mt-1.5 space-y-1 text-xs">
              {overdueCount > 0 ? (
                <li className="flex items-center gap-2 font-medium text-destructive">
                  <span className="size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden />
                  {overdueCount} overdue {overdueCount === 1 ? "deadline" : "deadlines"}
                </li>
              ) : null}
              {stuckCount > 0 ? (
                <li className="flex items-center gap-2 font-medium text-foreground">
                  <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                  {stuckCount} weak {stuckCount === 1 ? "area" : "areas"}
                </li>
              ) : null}
              {waitingCount > 0 ? (
                <li className="flex items-center gap-2 font-medium text-foreground">
                  <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                  {waitingCount} waiting on you
                </li>
              ) : null}
              {upcomingCount > 0 ? (
                <li className="flex items-center gap-2 text-muted-foreground">
                  <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden />
                  {upcomingCount} upcoming {upcomingCount === 1 ? "deadline" : "deadlines"}
                </li>
              ) : null}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="courses-title">
        <h2 id="courses-title" className="text-base font-semibold">
          {org ? `${org.name} courses & progress` : "Courses & progress"}
        </h2>
        <ul className={`mt-3 grid gap-3 ${visibleCourses.length > 1 ? "md:grid-cols-2" : "grid-cols-1"}`}>
          {visibleCourses.map((item) => {
            const chapterStatus = item.currentChapter
              ? `Current chapter: ${item.currentChapter}`
              : item.percentComplete >= 100
                ? "Completed"
                : item.percentComplete > 0
                  ? "In progress"
                  : "Not started yet";
            const lastActive =
              item.lastActiveLabel === "Never" || item.lastActiveLabel === "No activity"
                ? "No activity yet"
                : `Last active ${item.lastActiveLabel}`;

            return (
              <li key={item.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate text-sm font-semibold text-foreground">{item.course?.title ?? "Course"}</p>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{Math.round(item.percentComplete)}%</span>
                  </div>
                  <div className="mt-2">
                    <Bar percent={item.percentComplete} />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {item.chapterCount > 0
                      ? `${item.chaptersCompleted} of ${item.chapterCount} chapters`
                      : "No chapters published"}{" "}
                    · {item.maxScore ? `${item.score}/${item.maxScore} points` : "No score yet"} · {lastActive}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-foreground">
                      <BookOpen className="mr-1 inline size-3.5 align-[-2px] text-muted-foreground" aria-hidden />
                      {chapterStatus}
                    </span>
                    {item.attention.map((flag) => (
                      <span
                        key={flag.kind}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-0.5 font-medium text-foreground"
                      >
                        <span className="size-1.5 rounded-full bg-primary" aria-hidden />
                        {flag.label.endsWith("waiting") ? `${flag.label} for review` : flag.label}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="shrink-0">
                  <Link href={item.evaluationHref} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-sm font-medium text-foreground hover:bg-muted/60">
                    Open full progress <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {waitingCount > 0 ? (
        <section aria-labelledby="waiting-title" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 id="waiting-title" className="text-base font-semibold">Waiting on you</h2>
          <ul className="mt-3 space-y-2">
            {answers.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                    <MessageSquareText className="size-4 shrink-0" aria-hidden /> Answer to check
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    <Link href={`/courses/${encodeURIComponent(item.courseSlug)}`} className="underline-offset-2 hover:underline">
                      {item.courseTitle}
                    </Link>{" "}
                    ›{" "}
                    <Link href={item.chapterHref} className="underline-offset-2 hover:underline">
                      {item.chapterTitle}
                    </Link>
                  </p>
                </div>
                <Link href={`/review/${item.id}`} className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                  Review
                </Link>
              </li>
            ))}
            {questions.map((thread) => (
              <li key={thread.id} className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                    <CircleHelp className="size-4 shrink-0" aria-hidden /> {thread.needsReply ? "Question needs your reply" : "Open question, waiting on the learner"}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    <Link href={thread.courseHref} className="underline-offset-2 hover:underline">
                      {thread.courseTitle}
                    </Link>
                    {thread.chapterTitle ? (
                      <>
                        {" › "}
                        {thread.chapterHref ? (
                          <Link href={thread.chapterHref} className="underline-offset-2 hover:underline">
                            {thread.chapterTitle}
                          </Link>
                        ) : (
                          thread.chapterTitle
                        )}
                      </>
                    ) : null}
                  </p>
                </div>
                <Link href={`/help/${thread.id}`} className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                  Open chat
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {monitor ? <LearnerMonitorPanel monitor={monitor} /> : null}
    </div>
  );
}
