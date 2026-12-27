"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Download, Search } from "lucide-react";
import { Dot } from "@/components/brand/dot";
import { apiFetch } from "@/lib/api-client";
import type {
  OrganizationDetail,
  OrganizationReportRow,
  OrganizationReportStatus,
} from "@/shared/api/organizations";

const STATUS_OPTIONS: Array<{ value: "" | OrganizationReportStatus; label: string }> = [
  { value: "", label: "All statuses" },
  { value: "overdue", label: "Overdue" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "not_started", label: "Not started" },
];

const DAYS_OF_WEEK = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const FALLBACK_ENROLLMENT_LABELS: Record<string, string> = {
  ACTIVE: "In progress",
  COMPLETED: "Completed",
  NOT_ENROLLED: "Not started",
  PAYMENT_REQUIRED: "Awaiting payment",
  PENDING_ACCOUNT: "Pending account",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const CONTROL_CLASS =
  "h-9 rounded-md border border-border bg-background px-2.5 text-sm text-foreground outline-none transition-colors focus-visible:border-primary";

type RowVisualState = {
  bucket: OrganizationReportStatus;
  label: string;
  dotClass: string | null;
  textClass: string;
};

function classifyRow(row: OrganizationReportRow): RowVisualState {
  if (row.completedAt !== null || row.enrollment === "COMPLETED") {
    return { bucket: "completed", label: "Completed", dotClass: "bg-foreground", textClass: "text-foreground" };
  }
  if (row.overdueModules > 0) {
    return { bucket: "overdue", label: "Overdue", dotClass: null, textClass: "text-destructive" };
  }
  if (
    row.enrollment === "NOT_ENROLLED" ||
    (row.progressPercent === 0 && !row.lastActiveAt && row.enrollment === "ACTIVE")
  ) {
    return { bucket: "not_started", label: "Not started", dotClass: "bg-muted-foreground/40", textClass: "text-muted-foreground" };
  }
  if (row.enrollment === "ACTIVE") {
    return { bucket: "in_progress", label: "In progress", dotClass: "bg-primary", textClass: "text-foreground" };
  }
  return {
    bucket: "not_started",
    label: FALLBACK_ENROLLMENT_LABELS[row.enrollment] ?? "Not started",
    dotClass: "bg-muted-foreground/40",
    textClass: "text-muted-foreground",
  };
}

function buildReportQueryString(filters: {
  teamId: string;
  courseId: string;
  status: "" | OrganizationReportStatus;
  search: string;
}): string {
  const params = new URLSearchParams();
  if (filters.teamId) params.set("teamId", filters.teamId);
  if (filters.courseId) params.set("courseId", filters.courseId);
  if (filters.status) params.set("status", filters.status);
  if (filters.search.trim()) params.set("search", filters.search.trim());
  const query = params.toString();
  return query ? `?${query}` : "";
}

function formatDate(iso: string | null): string {
  return iso ? DATE_FORMATTER.format(new Date(iso)) : "-";
}

function formatStudyTime(seconds: number): string {
  if (seconds <= 0) return "0m";
  if (seconds < 60) return "<1m";
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${totalMinutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function WeeklyScheduleCard({
  organizationId,
  defaultEmail,
}: {
  organizationId: string;
  defaultEmail: string;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(defaultEmail);
  const [dayOfWeek, setDayOfWeek] = useState("1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      await apiFetch(`/api/v1/organizations/${encodeURIComponent(organizationId)}/reports/schedule`, {
        method: "POST",
        json: { email, dayOfWeek: Number(dayOfWeek) },
      });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not schedule report.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30"
      >
        <div>
          <span className="block text-sm font-medium text-foreground">Weekly report schedule</span>
          <span className="block text-xs text-muted-foreground">
            Send a weekly summary email to your inbox.
          </span>
        </div>
        <ChevronDown
          className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {open ? (
        <div className="border-t border-border px-4 py-3.5">
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              <span>Email</span>
              <input
                className={`${CONTROL_CLASS} block w-60`}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="reports@company.com"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              <span>Day of week</span>
              <select
                className={`${CONTROL_CLASS} block w-36`}
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(e.target.value)}
              >
                {DAYS_OF_WEEK.map((day, index) => (
                  <option key={day} value={index}>{day}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!email || saving}
              onClick={() => void save()}
              className="inline-flex h-9 items-center rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save schedule"}
            </button>
            {saved ? (
              <span role="status" className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                <Check className="size-3.5 text-primary" aria-hidden />
                Weekly report scheduled.
              </span>
            ) : null}
          </div>
          {error ? <p role="alert" className="mt-2 text-xs text-destructive">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export function OrganizationReports({ detail }: { detail: OrganizationDetail }) {
  const [rows, setRows] = useState<OrganizationReportRow[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<{ key: string; message: string } | null>(null);

  const [teamId, setTeamId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [status, setStatus] = useState<"" | OrganizationReportStatus>("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const queryString = useMemo(
    () => buildReportQueryString({ teamId, courseId, status, search: debouncedSearch }),
    [teamId, courseId, status, debouncedSearch],
  );
  const csvQueryString = useMemo(
    () => buildReportQueryString({ teamId, courseId, status, search }),
    [teamId, courseId, status, search],
  );

  const requestKey = `${detail.id}|${queryString}`;
  const loading = loadedKey !== requestKey;
  const activeFetchError = fetchError?.key === requestKey ? fetchError.message : null;

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<OrganizationReportRow[]>(
      `/api/v1/organizations/${encodeURIComponent(detail.id)}/reports${queryString}`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) {
          setRows(data);
          setFetchError(null);
          setLoadedKey(requestKey);
        }
      })
      .catch((e) => {
        if (controller.signal.aborted || (e instanceof Error && e.name === "AbortError")) return;
        setFetchError({
          key: requestKey,
          message: e instanceof Error ? e.message : "Could not load reports.",
        });
        setLoadedKey(requestKey);
      });
    return () => controller.abort();
  }, [detail.id, queryString, requestKey]);

  const accessibleClasses = useMemo(
    () => detail.classes.filter((c) => detail.viewerRole === "ADMIN" || c.canOpen),
    [detail.classes, detail.viewerRole],
  );

  const courseOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of accessibleClasses) {
      for (const course of c.courses) map.set(course.id, course.title);
    }
    return [...map.entries()]
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [accessibleClasses]);

  const summary = useMemo(() => {
    let completed = 0;
    let overdue = 0;
    let progressSum = 0;
    let scoreSum = 0;
    let scoredCount = 0;

    for (const row of rows) {
      const state = classifyRow(row);
      if (state.bucket === "completed") completed += 1;
      else if (state.bucket === "overdue") overdue += 1;

      progressSum += clampPercent(row.progressPercent);
      if (row.scorePercent !== null) {
        scoreSum += clampPercent(row.scorePercent);
        scoredCount += 1;
      }
    }

    const total = rows.length;
    return {
      total,
      completed,
      overdue,
      avgProgress: total ? Math.round(progressSum / total) : 0,
      avgScore: scoredCount ? Math.round(scoreSum / scoredCount) : null,
    };
  }, [rows]);

  const csvHref = `/api/v1/organizations/${encodeURIComponent(detail.id)}/reports.csv${csvQueryString}`;
  const hasFilters = Boolean(teamId || courseId || status || search.trim());
  const isCompany = detail.type === "COMPANY";
  const groupLabel = isCompany ? "Team" : "Class";
  const groupLabelPlural = isCompany ? "teams" : "classes";

  function clearFilters() {
    setTeamId("");
    setCourseId("");
    setStatus("");
    setSearch("");
    setDebouncedSearch("");
  }

  return (
    <section aria-label="Reports" className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {isCompany ? "Team training reports" : "Learner reports"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Progress, scores, overdue modules, and study time by{" "}
          {isCompany ? "employee, team, and" : "learner, class, and"} course.
          {detail.viewerRole === "MENTOR"
            ? ` Showing only ${groupLabelPlural} you ${isCompany ? "lead" : "teach"}.`
            : ""}
        </p>
      </div>

      <dl
        aria-label="Report summary"
        className="grid grid-cols-2 divide-y divide-border rounded-xl border border-border bg-card sm:grid-cols-4 sm:divide-x sm:divide-y-0"
      >
        <div className="px-4 py-3.5">
          <dt className="text-xs font-medium text-muted-foreground">Enrollments</dt>
          <dd className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums text-foreground">{summary.total}</span>
            <span className="text-xs tabular-nums text-muted-foreground">{summary.completed} completed</span>
          </dd>
        </div>

        <div className="px-4 py-3.5">
          <dt className="text-xs font-medium text-muted-foreground">Avg progress</dt>
          <dd className="mt-1 flex items-center gap-2.5">
            <span className="text-xl font-semibold tabular-nums text-foreground">
              {summary.total > 0 ? `${summary.avgProgress}%` : "-"}
            </span>
            {summary.total > 0 ? (
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${summary.avgProgress}%` }} />
              </div>
            ) : null}
          </dd>
        </div>

        <div className="px-4 py-3.5">
          <dt className="text-xs font-medium text-muted-foreground">Avg score</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
            {summary.avgScore !== null ? `${summary.avgScore}%` : "-"}
          </dd>
        </div>

        <div className="px-4 py-3.5">
          <dt className="text-xs font-medium text-muted-foreground">Overdue</dt>
          <dd className={`mt-1 text-xl font-semibold tabular-nums ${summary.overdue > 0 ? "text-destructive" : "text-foreground"}`}>
            {summary.overdue}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
        <div className="relative min-w-[180px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            type="search"
            aria-label="Search members"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or email"
            className={`${CONTROL_CLASS} w-full pl-8`}
          />
        </div>

        <select
          aria-label={groupLabel}
          value={teamId}
          onChange={(e) => setTeamId(e.target.value)}
          className={`${CONTROL_CLASS} w-full sm:w-40`}
        >
          <option value="">All {groupLabelPlural}</option>
          {accessibleClasses.map((team) => (
            <option key={team.id} value={team.id}>{team.name}</option>
          ))}
        </select>

        <select
          aria-label="Course"
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
          className={`${CONTROL_CLASS} w-full sm:w-44`}
        >
          <option value="">All courses</option>
          {courseOptions.map((course) => (
            <option key={course.id} value={course.id}>{course.title}</option>
          ))}
        </select>

        <select
          aria-label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as "" | OrganizationReportStatus)}
          className={`${CONTROL_CLASS} w-full sm:w-36`}
        >
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value || "all"} value={opt.value}>{opt.label}</option>
          ))}
        </select>

        {hasFilters ? (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            Clear
          </button>
        ) : null}

        {detail.policy.effective.csvExportsEnabled ? (
        <a
          href={csvHref}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 sm:ml-auto"
        >
          <Download className="size-3.5" aria-hidden />
          Export CSV
        </a>
        ) : null}
      </div>

      {activeFetchError ? <p role="alert" className="text-sm text-destructive">{activeFetchError}</p> : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="border-b border-border bg-muted/30 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            <tr>
              <th className="w-[24%] px-3 py-3 font-semibold">Student</th>
              <th className="w-[24%] px-3 py-3 font-semibold">{groupLabel} &amp; Course</th>
              <th className="w-[15%] px-3 py-3 font-semibold whitespace-nowrap">Status</th>
              <th className="w-[14%] px-3 py-3 font-semibold whitespace-nowrap">Progress</th>
              <th className="w-[10%] px-3 py-3 text-right font-semibold whitespace-nowrap">Score</th>
              <th className="w-[13%] px-3 py-3 text-right font-semibold whitespace-nowrap">Activity</th>
            </tr>
          </thead>
          <tbody className={`divide-y divide-border transition-opacity ${loading && rows.length > 0 ? "opacity-60" : ""}`}>
            {rows.map((row) => {
              const state = classifyRow(row);
              const progress = clampPercent(row.progressPercent);
              return (
                <tr key={`${row.memberId}:${row.team}:${row.courseId}`} className="transition-colors hover:bg-muted/30">
                  <td className="px-3 py-3 align-middle">
                    <div className="truncate font-medium text-foreground">{row.memberName}</div>
                    {row.email && row.email !== row.memberName ? (
                      <div className="truncate text-xs text-muted-foreground">{row.email}</div>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 align-middle">
                    <div className="truncate text-xs font-medium text-foreground">{row.course}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="truncate">{row.team}</span>
                      {row.certificateIssued ? (
                        <span className="inline-flex items-center gap-0.5 text-[11px] text-primary">
                          <Check className="size-3" aria-hidden />
                          Certified
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-3 align-middle">
                    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${state.textClass}`}>
                      {state.dotClass ? <span className={`size-1.5 shrink-0 rounded-full ${state.dotClass}`} aria-hidden /> : null}
                      <span>{state.label}</span>
                    </span>
                    {row.overdueModules > 0 ? (
                      <div className="mt-0.5 text-[11px] font-medium text-destructive whitespace-nowrap">
                        {row.overdueModules} overdue
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 align-middle whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
                      </div>
                      <span className="w-8 shrink-0 text-right text-xs font-medium tabular-nums text-foreground">
                        {progress}%
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right align-middle tabular-nums text-foreground">
                    {row.scorePercent !== null ? `${row.scorePercent}%` : <span className="text-muted-foreground">-</span>}
                  </td>
                  <td className="px-3 py-3 text-right align-middle text-xs tabular-nums text-muted-foreground">
                    <div className="whitespace-nowrap font-medium text-foreground">{formatStudyTime(row.timeSpentSeconds)}</div>
                    <div className="whitespace-nowrap">{formatDate(row.lastActiveAt)}</div>
                  </td>
                </tr>
              );
            })}
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-sm text-muted-foreground">
                  Loading reports...
                </td>
              </tr>
            ) : null}
            {!loading && rows.length === 0 && !activeFetchError ? (
              <tr>
                <td colSpan={6} className="px-4 py-12">
                  <div className="flex flex-col items-center justify-center gap-3 text-center">
                    <Dot mood="sleep" size={64} />
                    <p className="text-sm text-muted-foreground">
                      {hasFilters ? "No report rows match the current filters." : "No enrollment data yet."}
                    </p>
                    {hasFilters ? (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="inline-flex h-8 items-center rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                      >
                        Clear filters
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {detail.viewerRole === "ADMIN" ? (
        <WeeklyScheduleCard organizationId={detail.id} defaultEmail={detail.billingEmail ?? ""} />
      ) : null}
    </section>
  );
}
