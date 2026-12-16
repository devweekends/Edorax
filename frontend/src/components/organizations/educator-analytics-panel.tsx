"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Clock, GraduationCap, Trophy, Users } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { countLabel, organizationClassHref, organizationHref } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import { Dot } from "@/components/brand/dot";
import {
  ClassFilterDropdown,
  ClassThumb,
  type ClassFilterOption,
} from "@/components/organizations/class-filter-dropdown";
import type {
  EducatorDailyActivityPoint,
  EducatorDistributionBucket,
  EducatorOrgDashboardView,
} from "@/shared/api/org-educator-dashboard";
import type { OrganizationDetail } from "@/shared/api/organizations";

type WindowDays = 14 | 30;

function formatMinutes(minutes: number): string {
  if (minutes <= 0) return "0m";
  if (minutes < 60) return `${minutes}m`;
  const hours = minutes / 60;
  return hours >= 10 ? `${Math.round(hours)}h` : `${hours.toFixed(1)}h`;
}

function formatShortDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function KpiCard({
  label,
  value,
  subtext,
  badge,
  icon,
}: {
  label: string;
  value: string | number;
  subtext: string;
  badge?: string;
  icon: ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{label}</dt>
        <span className="text-muted-foreground">{icon}</span>
      </div>
      <div className="space-y-1">
        <div className="flex items-baseline gap-2">
          <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{value}</dd>
          {badge ? (
            <span className="whitespace-nowrap rounded-md border border-[#2434E0]/20 bg-[#2434E0]/8 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[#2434E0] dark:text-[#93A4FF]">
              {badge}
            </span>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">{subtext}</p>
      </div>
    </div>
  );
}

function ActivityTrendChart({
  points,
  windowDays,
  onWindowChange,
}: {
  points: EducatorDailyActivityPoint[];
  windowDays: WindowDays;
  onWindowChange: (days: WindowDays) => void;
}) {
  const sliced = useMemo(() => points.slice(-windowDays), [points, windowDays]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const totalMinutes = sliced.reduce((sum, p) => sum + p.studyMinutes, 0);
  const peakDay = sliced.reduce<EducatorDailyActivityPoint | null>(
    (best, cur) => (!best || cur.studyMinutes > best.studyMinutes ? cur : best),
    null,
  );
  const maxMinutes = Math.max(15, ...sliced.map((p) => p.studyMinutes));
  const activeIndex = hoveredIdx !== null && hoveredIdx < sliced.length ? hoveredIdx : sliced.length - 1;
  const activePoint = sliced[activeIndex] ?? null;

  return (
    <section aria-label="Daily study activity" className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Daily study activity</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Total study time and active students per day ({formatMinutes(totalMinutes)} across {windowDays} days
            {peakDay && peakDay.studyMinutes > 0 ? ` · Peak ${formatShortDate(peakDay.date)}` : ""}).
          </p>
        </div>

        <div className="flex items-center gap-3">
          {activePoint ? (
            <div className="hidden rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs sm:flex sm:items-center sm:gap-2">
              <span className="font-medium text-foreground">{formatShortDate(activePoint.date)}</span>
              <span className="text-muted-foreground">·</span>
              <span className="font-semibold tabular-nums text-[#2434E0] dark:text-[#93A4FF]">
                {formatMinutes(activePoint.studyMinutes)}
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="tabular-nums text-muted-foreground">
                {countLabel(activePoint.activeLearners, "student", "students")}
              </span>
            </div>
          ) : null}

          <div
            role="group"
            aria-label="Activity timeframe"
            className="inline-flex overflow-hidden rounded-lg border border-border bg-background"
          >
            {([14, 30] as const).map((days, idx) => (
              <button
                key={days}
                type="button"
                onClick={() => {
                  onWindowChange(days);
                  setHoveredIdx(null);
                }}
                aria-pressed={windowDays === days}
                className={cn(
                  "h-8 px-2.5 text-xs font-medium transition-colors",
                  idx > 0 && "border-l border-border",
                  windowDays === days
                    ? "bg-[#2434E0] text-white"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {totalMinutes === 0 ? (
        <div className="mt-5 flex flex-col items-center rounded-xl border border-dashed border-border px-4 py-8 text-center">
          <Dot mood="sleep" size={56} />
          <p className="mt-2 text-xs text-muted-foreground">
            No recorded study minutes in this {windowDays}-day window yet.
          </p>
        </div>
      ) : (
        <div className="mt-5 space-y-2">
          <div className="flex h-36 items-end gap-1 rounded-xl border border-border/70 bg-muted/20 px-3 pt-4 pb-2">
            {sliced.map((point, idx) => {
              const barPct = point.studyMinutes > 0 ? Math.max(8, Math.round((point.studyMinutes / maxMinutes) * 100)) : 2;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={point.date}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  aria-label={`${formatShortDate(point.date)}: ${formatMinutes(point.studyMinutes)}, ${point.activeLearners} active`}
                  className="group flex h-full flex-1 flex-col items-center justify-end gap-1 outline-none"
                >
                  <div className="flex w-full flex-1 items-end justify-center">
                    <div
                      className={cn(
                        "w-full max-w-5 rounded-t-sm transition-all",
                        point.studyMinutes === 0
                          ? "bg-muted-foreground/20"
                          : isSelected
                            ? "bg-[#2434E0]"
                            : "bg-[#2434E0]/65 group-hover:bg-[#2434E0]",
                      )}
                      style={{ height: `${barPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
            <span>{sliced[0] ? formatShortDate(sliced[0].date) : ""}</span>
            {activePoint ? (
              <span className="font-medium text-foreground sm:hidden">
                {formatShortDate(activePoint.date)}: {formatMinutes(activePoint.studyMinutes)} ({activePoint.activeLearners} active)
              </span>
            ) : null}
            <span>{sliced[sliced.length - 1] ? formatShortDate(sliced[sliced.length - 1]!.date) : ""}</span>
          </div>
        </div>
      )}
    </section>
  );
}

function HorizontalBucketsCard({
  title,
  subtitle,
  buckets,
  toneColor,
  emptyText,
}: {
  title: string;
  subtitle: string;
  buckets: EducatorDistributionBucket[];
  toneColor: (label: string, index: number) => string;
  emptyText: string;
}) {
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

  return (
    <section aria-label={title} className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5">
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            {total} {total === 1 ? "record" : "records"}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      </div>

      {total === 0 ? (
        <div className="mt-5 flex flex-col items-center rounded-xl border border-dashed border-border px-4 py-8 text-center">
          <Dot mood="sleep" size={52} />
          <p className="mt-2 text-xs text-muted-foreground">{emptyText}</p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {buckets.map((bucket, idx) => {
            const sharePct = Math.round((bucket.count / total) * 100);
            const barWidth = bucket.count > 0 ? Math.max(4, Math.round((bucket.count / maxBucket) * 100)) : 0;
            return (
              <li key={bucket.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">{bucket.label}</span>
                  <span className="whitespace-nowrap tabular-nums text-muted-foreground">
                    <span className="font-semibold text-foreground">{bucket.count}</span> ({sharePct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div
                    className="h-full rounded-full transition-[width]"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: toneColor(bucket.label, idx),
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function EducatorAnalyticsPanel({ detail }: { detail: OrganizationDetail }) {
  const [state, setState] = useState<{
    orgId: string | null;
    data: EducatorOrgDashboardView | null;
    error: string | null;
  }>({ orgId: null, data: null, error: null });
  const [windowDays, setWindowDays] = useState<WindowDays>(14);
  const [classFilter, setClassFilter] = useState<string>("all");

  useEffect(() => {
    let active = true;
    apiFetch<EducatorOrgDashboardView>(
      `/api/v1/organizations/${encodeURIComponent(detail.id)}/educator-dashboard`,
    )
      .then((view) => {
        if (active) setState({ orgId: detail.id, data: view, error: null });
      })
      .catch((err: unknown) => {
        if (active) {
          setState({
            orgId: detail.id,
            data: null,
            error: err instanceof Error ? err.message : "Could not load academy analytics.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [detail.id]);

  const loading = state.orgId !== detail.id;
  const { data, error } = state;
  const baseHref = organizationHref(detail.id);

  const coverByClassId = useMemo(
    () =>
      new Map(
        detail.classes.map((cls) => [cls.id, cls.courses.find((c) => Boolean(c.coverUrl))?.coverUrl ?? null]),
      ),
    [detail.classes],
  );

  const classOptions = useMemo<ClassFilterOption[]>(() => {
    if (!data) return [];
    return data.cohorts.map((cohort) => ({
      id: cohort.id,
      name: cohort.name,
      teacherName: cohort.teacherName,
      count: cohort.memberCount,
      coverUrl: cohort.coverUrl ?? coverByClassId.get(cohort.id) ?? null,
    }));
  }, [data, coverByClassId]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading academy analytics">
        <div className="h-24 rounded-2xl border border-border bg-card" />
        <div className="h-56 rounded-2xl border border-border bg-card" />
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="h-56 rounded-2xl border border-border bg-card" />
          <div className="h-56 rounded-2xl border border-border bg-card" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <p role="alert" className="rounded-2xl border border-border bg-card p-6 text-sm text-destructive">
        {error ?? "Could not load academy analytics."}
      </p>
    );
  }

  const { kpis, cohorts, instructors, courses, analytics } = data;
  const selectedCohort = classFilter !== "all" ? cohorts.find((c) => c.id === classFilter) ?? null : null;

  const seriesPoints =
    selectedCohort?.dailyActivity30d ?? analytics?.dailyActivity30d ?? [];

  const studyMinutesInWindow = seriesPoints
    .slice(-windowDays)
    .reduce((sum, p) => sum + p.studyMinutes, 0);

  const classLearnersTotal = selectedCohort
    ? selectedCohort.memberCount
    : analytics?.summary.classLearners ?? kpis.totalLearners;
  const classActive7d = selectedCohort
    ? selectedCohort.activeLearners7d ?? 0
    : analytics?.summary.classActiveLearners7d ?? kpis.activeLearners7d;
  const activeRatePct = classLearnersTotal > 0 ? Math.round((classActive7d / classLearnersTotal) * 100) : 0;

  const completionPct = selectedCohort ? selectedCohort.avgProgressPercent : kpis.completionRatePercent;
  const completionSubtext = selectedCohort
    ? `${countLabel(selectedCohort.memberCount, "student", "students")} · ${selectedCohort.overdueCount} overdue`
    : `${analytics?.summary.completedEnrollments ?? 0} of ${analytics?.summary.totalEnrollments ?? 0} enrollments completed`;

  const avgScore = selectedCohort ? selectedCohort.avgScorePercent ?? null : analytics?.summary.avgScorePercent ?? null;

  const sortedCohorts = [...cohorts].sort((a, b) => b.avgProgressPercent - a.avgProgressPercent);
  const sortedCourses = [...courses].sort((a, b) => b.avgProgressPercent - a.avgProgressPercent);
  const maxWorkloadScale = Math.max(8, ...instructors.map((inst) => inst.pendingReviews + inst.openHelpThreads));

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Academy analytics</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Study velocity, score outcomes, and completion trends across your organization.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cohorts.length > 1 ? (
            <ClassFilterDropdown
              value={classFilter}
              allValue="all"
              onChange={setClassFilter}
              classes={classOptions}
              allTitle="All classes"
              allSubtitle={`${classOptions.length} active classes`}
              groupSingular="class"
              groupPlural="classes"
              countWord="student"
            />
          ) : null}

          <Link
            href={`${baseHref}?tab=reports`}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            <span>Open full reports</span>
            <ArrowRight className="size-3.5 text-[#2434E0]" aria-hidden />
          </Link>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
        <KpiCard
          label={`Study time (${windowDays}d)`}
          value={formatMinutes(studyMinutesInWindow)}
          subtext={selectedCohort ? `In ${selectedCohort.name}` : "Across active cohorts"}
          icon={<Clock className="size-4" aria-hidden />}
        />
        <KpiCard
          label="Active students (7d)"
          value={`${classActive7d} / ${classLearnersTotal}`}
          badge={`${activeRatePct}%`}
          subtext={`${Math.max(0, classLearnersTotal - classActive7d)} inactive 7d+`}
          icon={<Users className="size-4" aria-hidden />}
        />
        <KpiCard
          label={selectedCohort ? "Class progress" : "Completion rate"}
          value={`${completionPct}%`}
          subtext={completionSubtext}
          icon={<GraduationCap className="size-4" aria-hidden />}
        />
        <KpiCard
          label="Average score"
          value={avgScore !== null ? `${avgScore}%` : "No grades"}
          badge={kpis.certificatesTotal > 0 ? `${kpis.certificatesTotal} certs` : undefined}
          subtext={`${kpis.pendingReviews} pending ${kpis.pendingReviews === 1 ? "review" : "reviews"} · ${kpis.certificatesTotal} certificates`}
          icon={<Trophy className="size-4" aria-hidden />}
        />
      </dl>

      <ActivityTrendChart
        points={seriesPoints}
        windowDays={windowDays}
        onWindowChange={setWindowDays}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <HorizontalBucketsCard
          title="Progress stage breakdown"
          subtitle="Where enrollments stand from start to course completion."
          buckets={analytics?.progressDistribution ?? []}
          emptyText="Enroll students into courses to inspect completion stages."
          toneColor={(label) => {
            if (label === "Completed") return "#059669";
            if (label === "Not started") return "#94A3B8";
            return "#2434E0";
          }}
        />

        <HorizontalBucketsCard
          title="Assessment score brackets"
          subtitle="Graded course performance across completed quizzes and exercises."
          buckets={analytics?.scoreDistribution ?? []}
          emptyText="Scores appear once students complete graded exercises."
          toneColor={(label) => {
            if (label === "90–100%") return "#059669";
            if (label === "80–89%") return "#2434E0";
            if (label === "60–79%") return "#D97706";
            return "#DC2626";
          }}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Cohort progress comparison" className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground">Class comparison</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">Progress, average score, and study time by class.</p>
            </div>
            <Link
              href={`${baseHref}?tab=classes`}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-[#2434E0] hover:underline"
            >
              All classes
            </Link>
          </div>

          {sortedCohorts.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {sortedCohorts.map((cohort) => (
                <li key={cohort.id} className="rounded-xl border border-border/80 bg-background/60 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ClassThumb
                        name={cohort.name}
                        coverUrl={cohort.coverUrl ?? coverByClassId.get(cohort.id) ?? null}
                        size="md"
                      />
                      <div className="min-w-0">
                        <Link
                          href={organizationClassHref(detail.id, cohort.id)}
                          className="inline-flex max-w-full items-center gap-1 truncate text-sm font-medium text-foreground hover:text-[#2434E0] hover:underline"
                        >
                          <span className="truncate">{cohort.name}</span>
                          <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        </Link>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {cohort.teacherName} · {countLabel(cohort.memberCount, "student", "students")}
                          {typeof cohort.studyHours30d === "number" ? ` · ${cohort.studyHours30d}h studied` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <span className="text-sm font-semibold tabular-nums text-foreground">
                        {cohort.avgProgressPercent}%
                      </span>
                      {cohort.overdueCount > 0 ? (
                        <p className="text-[11px] font-medium text-destructive">{cohort.overdueCount} overdue</p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          {cohort.avgScorePercent !== null && cohort.avgScorePercent !== undefined
                            ? `${cohort.avgScorePercent}% score`
                            : "On track"}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div
                      className="h-full rounded-full bg-[#2434E0]"
                      style={{ width: `${Math.min(100, Math.max(0, cohort.avgProgressPercent))}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-5 flex flex-col items-center rounded-xl border border-dashed border-border px-4 py-8 text-center">
              <Dot mood="sleep" size={56} />
              <p className="mt-2 text-xs text-muted-foreground">Create classes to compare cohort progress.</p>
            </div>
          )}
        </section>

        <section aria-label="Course outcomes" className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground">Course performance</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">Progress, grades, and completions per course.</p>
            </div>
            <Link
              href={`${baseHref}?tab=courses`}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-[#2434E0] hover:underline"
            >
              All courses
            </Link>
          </div>

          {sortedCourses.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {sortedCourses.map((course) => (
                <li key={course.id} className="rounded-xl border border-border/80 bg-background/60 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ClassThumb name={course.title} coverUrl={course.coverUrl ?? null} size="md" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{course.title}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {course.enrolledCount} enrolled · {course.completedCount} completed
                          {course.avgScorePercent !== null && course.avgScorePercent !== undefined
                            ? ` · ${course.avgScorePercent}% avg score`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <span className="text-sm font-semibold tabular-nums text-foreground">
                        {course.avgProgressPercent}%
                      </span>
                      <p className="text-[11px] text-muted-foreground">
                        {countLabel(course.certificatesCount, "cert", "certs")}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div
                      className="h-full rounded-full bg-[#2434E0]"
                      style={{ width: `${Math.min(100, Math.max(0, course.avgProgressPercent))}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-5 flex flex-col items-center rounded-xl border border-dashed border-border px-4 py-8 text-center">
              <Dot mood="sleep" size={56} />
              <p className="mt-2 text-xs text-muted-foreground">Add organization courses to see outcomes here.</p>
            </div>
          )}
        </section>
      </div>

      <section aria-label="Instructor workload bar chart" className="rounded-2xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Instructor queue load</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Open grading reviews and student help threads per instructor (scaled to capacity).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="size-2.5 rounded-xs bg-[#2434E0]" /> Pending reviews
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="size-2.5 rounded-xs bg-[#D97706]" /> Open questions
            </span>
            <Link href={`${baseHref}?tab=instructors`} className="whitespace-nowrap font-medium text-[#2434E0] hover:underline">
              Open instructors
            </Link>
          </div>
        </div>

        {instructors.length > 0 ? (
          <ul className="mt-4 space-y-3">
            {instructors.map((inst) => {
              const reviewPct = Math.round((inst.pendingReviews / maxWorkloadScale) * 100);
              const helpPct = Math.round((inst.openHelpThreads / maxWorkloadScale) * 100);
              return (
                <li key={inst.userId} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium text-foreground">{inst.name}</span>
                    <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                      {countLabel(inst.pendingReviews, "review", "reviews")} · {countLabel(inst.openHelpThreads, "question", "questions")}
                    </span>
                  </div>
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                    {reviewPct > 0 ? (
                      <div className="h-full bg-[#2434E0]" style={{ width: `${reviewPct}%` }} />
                    ) : null}
                    {helpPct > 0 ? (
                      <div className="h-full bg-[#D97706]" style={{ width: `${helpPct}%` }} />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-4 flex items-center gap-4 rounded-xl border border-dashed border-border p-4">
            <Dot mood="wave" size={48} />
            <p className="text-xs text-muted-foreground">Invite instructors to see queue distribution here.</p>
          </div>
        )}
      </section>
    </div>
  );
}
