import Link from "next/link";
import { ArrowRight, BarChart3, CircleCheck, Download, Star } from "lucide-react";
import { StarRating } from "@/components/learn/star-rating";
import type { CourseReportView } from "@/shared/api/teach";
import type { CourseDiagnosticsView } from "@/shared/api/teach-diagnostics";
import type { IntegrityOverview } from "@/shared/api/integrity";
import { nowMs } from "@/server/time";
import { requireTeachSurface } from "@/server/auth/guards";
import { serverApiFetchCourse } from "@/lib/course-fetch";
import { cn } from "@/lib/utils";
import { formatStudyHours } from "@/lib/format-study-duration";
import { CourseInsightsTabs } from "@/components/teach/course-insights-tabs";
import { CourseNav } from "@/components/teach/course-nav";
import { IssueSymbol } from "@/components/teach/issue-symbol";
import { ActivityTrendChart } from "@/components/teach/diagnostics/activity-trend-chart";
import { buttonVariants } from "@/components/ui/button";

export default async function CourseReportsPage({
  params,
}: {
  params: Promise<{ courseSlug: string }>;
}) {
  const { courseSlug } = await params;
  await requireTeachSurface();
  const slug = encodeURIComponent(courseSlug);

  const [report, diagnostics, integrity] = await Promise.all([
    serverApiFetchCourse<CourseReportView>(`/api/v1/teach/courses/${slug}/reports`),
    serverApiFetchCourse<CourseDiagnosticsView>(`/api/v1/teach/courses/${slug}/diagnostics`).catch(() => null),
    serverApiFetchCourse<IntegrityOverview>(`/api/v1/teach/courses/${slug}/integrity/overview`).catch(() => null),
  ]);
  const { course, summary, enrollments, ratings } = report;
  const now = nowMs();

  const needsAttention = enrollments
    .filter((e) => e.atRisk || e.pendingReviews > 0)
    .sort((a, b) => Number(b.atRisk) - Number(a.atRisk) || b.pendingReviews - a.pendingReviews);
  const flaggedCount = integrity?.flagged.length ?? 0;
  const notStarted = Math.max(0, summary.enrolled - summary.started);
  const inProgress = Math.max(0, summary.started - summary.completed);
  const cohort = [
    { label: "Not started", count: notStarted, className: "bg-muted-foreground/40" },
    { label: "In progress", count: inProgress, className: "bg-primary" },
    { label: "Completed", count: summary.completed, className: "bg-emerald-500" },
  ];
  const modules = moduleHealth(diagnostics);

  return (
    <div className="space-y-7 pb-12">
      <CourseNav courseSlug={course.slug} active="insights" current="reports" />
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {course.title} · Insights
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">Overview</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            How is my course doing, and who needs me today?
          </p>
        </div>
        {summary.enrolled > 0 ? (
          <a
            href={`/api/v1/teach/courses/${encodeURIComponent(course.slug)}/reports/export`}
            className={cn(buttonVariants({ variant: "outline", size: "lg" }), "gap-2")}
          >
            <Download className="size-4" /> Export CSV
          </a>
        ) : null}
      </header>

      <CourseInsightsTabs courseSlug={course.slug} active="reports" />

      {summary.enrolled === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed bg-card/50 px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-2xl border bg-background">
            <BarChart3 className="size-5 text-muted-foreground" />
          </span>
          <h2 className="mt-4 text-base font-semibold">No learner data yet</h2>
          <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            Invite learners to this course. Their progress will appear here.
          </p>
          <Link href={`/courses/${course.slug}/mentees`} className={cn(buttonVariants({ size: "lg" }), "mt-5")}>
            Invite learners
          </Link>
        </div>
      ) : (
        <>
          <section aria-labelledby="needs-attention" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
            <h2 id="needs-attention" className="text-lg font-semibold tracking-tight">Needs attention</h2>
            {needsAttention.length === 0 && flaggedCount === 0 ? (
              <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                <CircleCheck className="size-4 text-emerald-600" aria-hidden />
                Nobody needs you right now. No at-risk learners, pending reviews, or integrity flags.
              </p>
            ) : (
              <ul className="mt-4 divide-y">
                {needsAttention.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                    <Link href={`/courses/${course.slug}/mentees/${e.id}`} className="min-w-0 flex-1 font-medium hover:underline">
                      {e.name}
                      <span className="block truncate text-xs font-normal text-muted-foreground">
                        {e.percentComplete}% complete · last active{" "}
                        {e.lastActiveAt ? relativeLastActive(now - Date.parse(e.lastActiveAt)) : "never"}
                      </span>
                    </Link>
                    {e.atRisk ? <IssueSymbol kind="at-risk" /> : null}
                    {e.pendingReviews > 0 ? (
                      <IssueSymbol kind="pending-review" label={`${e.pendingReviews} pending review${e.pendingReviews === 1 ? "" : "s"}`} />
                    ) : null}
                    <Link href={`/courses/${course.slug}/mentees/${e.id}`} className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
                      Open <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  </li>
                ))}
                {flaggedCount > 0 ? (
                  <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                    <span className="min-w-0 flex-1 font-medium">
                      Quiz integrity
                      <span className="block text-xs font-normal text-muted-foreground">
                        {flaggedCount} flagged attempt{flaggedCount === 1 ? "" : "s"} to look at
                      </span>
                    </span>
                    <IssueSymbol kind="integrity" />
                    <Link href={`/courses/${course.slug}/integrity`} className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
                      Review <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  </li>
                ) : null}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              At risk means inactive for {report.atRiskDays}+ days or more than 3 chapters behind the cohort median.
            </p>
          </section>

          <section aria-labelledby="cohort" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="cohort" className="text-lg font-semibold tracking-tight">Cohort</h2>
              <p className="text-sm text-muted-foreground">
                {summary.enrolled} learners · {summary.averageCompletion}% average progress
              </p>
            </div>
            <div className="mt-4 flex h-4 w-full overflow-hidden rounded-full bg-muted" role="img"
              aria-label={cohort.map((c) => `${c.label}: ${c.count}`).join(", ")}>
              {cohort.map((c) => (
                <span key={c.label} className={c.className} style={{ width: `${pct(c.count, summary.enrolled)}%` }} />
              ))}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {cohort.map((c) => (
                <li key={c.label} className="flex items-center gap-2">
                  <span className={cn("size-2.5 rounded-sm", c.className)} aria-hidden />
                  {c.label} <strong className="tabular-nums">{c.count}</strong>
                  <span className="text-muted-foreground">({pct(c.count, summary.enrolled)}%)</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-muted-foreground">
              Per-learner progress, scores and last activity live in{" "}
              <Link href={`/courses/${course.slug}/mentees`} className="font-medium text-foreground hover:underline">Learners</Link>.
            </p>
          </section>

          {diagnostics && diagnostics.dailyTrend.length > 0 ? (
            <>
              <ActivityTrendChart
                points={diagnostics.dailyTrend}
                totalStudyLabel={formatStudyHours(diagnostics.summary.totalStudySeconds)}
              />
              <details className="rounded-2xl border bg-card px-5 py-3 text-sm">
                <summary className="cursor-pointer font-medium">Trend data table</summary>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead><tr className="border-b text-muted-foreground">
                      <th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Active learners</th>
                      <th className="py-2 pr-3">Study minutes</th><th className="py-2">Submissions</th>
                    </tr></thead>
                    <tbody className="divide-y">
                      {diagnostics.dailyTrend.map((p) => (
                        <tr key={p.date}>
                          <td className="py-1.5 pr-3">{p.date}</td><td className="py-1.5 pr-3">{p.activeLearners}</td>
                          <td className="py-1.5 pr-3">{p.studyMinutes}</td><td className="py-1.5">{p.submissions}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : null}

          {modules.length > 0 ? (
            <section aria-labelledby="module-health" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="module-health" className="text-lg font-semibold tracking-tight">Module health</h2>
                <Link href={`/courses/${course.slug}/diagnostics`} className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
                  Where learners struggle <ArrowRight className="size-4" aria-hidden />
                </Link>
              </div>
              <ul className="mt-4 space-y-3">
                {modules.map((m) => (
                  <li key={m.id} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-center sm:gap-4">
                    <span className="truncate text-sm font-medium">{m.title}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-muted" role="img"
                      aria-label={`${m.title}: ${m.completion}% completion${m.avgScore != null ? `, ${m.avgScore}% average score` : ""}`}>
                      <span className={cn("block h-full rounded-full", m.completion < 40 ? "bg-amber-500" : "bg-primary")}
                        style={{ width: `${m.completion}%` }} />
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {m.completion}% complete{m.avgScore != null ? ` · ${m.avgScore}% avg score` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="ratings" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 id="ratings" className="text-lg font-semibold tracking-tight">What learners said</h2>
              <div className="text-right">
                <p className="flex items-center justify-end gap-1.5 text-2xl font-semibold tabular-nums">
                  <Star className="size-4 fill-current text-amber-500" aria-hidden />
                  {ratings.average != null ? ratings.average.toFixed(1) : "—"}
                </p>
                <p className="text-xs text-muted-foreground">{ratings.count} rating{ratings.count === 1 ? "" : "s"}</p>
              </div>
            </div>
            {ratings.count === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No ratings yet. Learners can rate the course after completing it.</p>
            ) : (
              <div className="mt-4 grid gap-5 sm:grid-cols-2">
                <div className="space-y-1">
                  {ratings.distribution.map((row) => {
                    const percent = Math.round((row.count / ratings.count) * 100);
                    return (
                      <div key={row.stars} className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="w-8 tabular-nums">{row.stars}★</span>
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full rounded-full bg-amber-500" style={{ width: `${percent}%` }} />
                        </span>
                        <span className="w-10 text-right tabular-nums">{percent}%</span>
                      </div>
                    );
                  })}
                </div>
                <ul className="space-y-2">
                  {ratings.recent.map((row) => (
                    <li key={row.id} className="rounded-lg border border-border p-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <StarRating value={row.rating} size={12} />
                        <span className="font-medium text-foreground">{row.reviewer}</span>
                      </div>
                      {row.review ? <p className="mt-1 text-sm text-muted-foreground">{row.review}</p> : null}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function moduleHealth(diagnostics: CourseDiagnosticsView | null) {
  if (!diagnostics) return [];
  const byModule = new Map<string, { id: string; title: string; completion: number[]; scores: number[] }>();
  for (const ch of diagnostics.chapters) {
    const entry = byModule.get(ch.moduleId) ?? { id: ch.moduleId, title: ch.moduleTitle, completion: [], scores: [] };
    entry.completion.push(ch.completionRate);
    if (ch.avgScorePercent != null) entry.scores.push(ch.avgScorePercent);
    byModule.set(ch.moduleId, entry);
  }
  return [...byModule.values()].map((m) => ({
    id: m.id,
    title: m.title,
    completion: Math.round(avg(m.completion)),
    avgScore: m.scores.length ? Math.round(avg(m.scores)) : null,
  }));
}

function avg(values: number[]): number {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
}

function pct(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 100);
}

function relativeLastActive(ms: number): string {
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}
