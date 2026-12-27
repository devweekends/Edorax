"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatPriceCents } from "@/lib/format-price";
import { organizationErrorText } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import {
  AdminEmptyState,
  AdminTable,
  AdminTableBody,
  AdminTableCell,
  AdminTableHead,
  AdminTableHeaderCell,
  AdminTableRow,
  adminSelectClassName,
} from "@/components/admin/admin-ui";
import type { OrganizationDetail } from "@/shared/api/organizations";

type Row = {
  id: string;
  learner: string;
  email: string | null;
  signedUp: boolean;
  unlinked: boolean;
  audience: "MEMBER" | "EXTERNAL";
  course: { id: string; title: string };
  lifecycle: string;
  source: string;
  progressPercent: number;
  enrolledAt: string;
  completedAt: string | null;
  amountCents: number;
  dueCents: number;
  currency: string;
};

type Result = {
  summary: { total: number; members: number; external: number; completed: number; paidCents: number };
  page: number;
  pageSize: number;
  total: number;
  rows: Row[];
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  COMPLETED: "Completed",
  PAYMENT_REQUIRED: "Awaiting payment",
  PENDING_ACCOUNT: "Not signed up",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

export function OrganizationEnrollments({ detail }: { detail: OrganizationDetail }) {
  const [courseId, setCourseId] = useState("");
  const [audience, setAudience] = useState<"MEMBER" | "EXTERNAL" | "">("MEMBER");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page) });
    if (courseId) params.set("courseId", courseId);
    if (audience) params.set("audience", audience);
    if (status) params.set("status", status);
    if (query) params.set("q", query);
    apiFetch<Result>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/enrollments?${params}`)
      .then((result) => {
        setData(result);
        setError(null);
      })
      .catch((reason) => setError(organizationErrorText(reason)));
  }, [detail.id, courseId, audience, status, query, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const filtering = Boolean(courseId || status || query);
  const reset = () => {
    setCourseId("");
    setStatus("");
    setSearch("");
    setQuery("");
    setPage(1);
  };
  const change = (apply: () => void) => {
    apply();
    setPage(1);
  };
  const pageCount = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const first = data && data.total ? (data.page - 1) * data.pageSize + 1 : 0;
  const last = data ? Math.min(data.page * data.pageSize, data.total) : 0;

  const audienceTabs: Array<{ key: "MEMBER" | "EXTERNAL" | ""; label: string; count: number | null }> = [
    { key: "MEMBER", label: "Internal", count: data?.summary.members ?? null },
    { key: "EXTERNAL", label: "External", count: data?.summary.external ?? null },
    { key: "", label: "All", count: data?.summary.total ?? null },
  ];

  return (
    <section aria-label="Enrollments" className="space-y-4">
      <div className="space-y-3 rounded-2xl border border-border/80 bg-card p-4 shadow-[0_1px_2px_rgb(10_15_44/4%)]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">Course enrollments</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {data
                ? `${data.summary.total} total · ${data.summary.completed} completed · ${formatPriceCents(data.summary.paidCents)} sales`
                : "Switch between your organization's learners and external buyers."}
            </p>
          </div>

          <div role="tablist" aria-label="Enrollment audience" className="flex flex-wrap gap-1.5">
            {audienceTabs.map((tab) => {
              const active = audience === tab.key;
              return (
                <button
                  key={tab.label}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => change(() => setAudience(tab.key))}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-[#2434E0] bg-[#2434E0] text-white"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count !== null ? (
                    <span className={cn("tabular-nums", active ? "text-white/80" : "text-muted-foreground")}>
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
          <div className="relative min-w-48 flex-1 sm:max-w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Search learners"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name or email..."
              className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-8 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>

          <select
            aria-label="Filter by course"
            value={courseId}
            onChange={(event) => change(() => setCourseId(event.target.value))}
            className={cn(adminSelectClassName, "h-9 w-auto max-w-52")}
          >
            <option value="">All courses</option>
            {detail.courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={status}
            onChange={(event) => change(() => setStatus(event.target.value))}
            className={cn(adminSelectClassName, "h-9 w-auto")}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="COMPLETED">Completed</option>
            <option value="PAYMENT_REQUIRED">Awaiting payment</option>
            <option value="CANCELLED">Cancelled</option>
          </select>

          {filtering ? (
            <Button type="button" variant="ghost" size="sm" onClick={reset}>
              Reset
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {data && data.rows.length === 0 ? (
        <AdminEmptyState
          title={
            filtering
              ? "No enrollments match these filters"
              : audience === "EXTERNAL"
                ? "No external learners yet"
                : "No enrollments yet"
          }
          description={
            filtering
              ? "Try clearing your search or switching the course or status filter."
              : audience === "EXTERNAL"
                ? "Outside buyers who purchase your organization's courses will appear here."
                : "Enrollments appear here as learners join your courses."
          }
        />
      ) : null}

      {data?.rows.length ? (
        <AdminTable minWidth="600px">
          <AdminTableHead>
            <tr>
              <AdminTableHeaderCell>Learner</AdminTableHeaderCell>
              <AdminTableHeaderCell>Course</AdminTableHeaderCell>
              <AdminTableHeaderCell className="w-px whitespace-nowrap">Status</AdminTableHeaderCell>
              <AdminTableHeaderCell className="w-px whitespace-nowrap">Progress</AdminTableHeaderCell>
              <AdminTableHeaderCell className="w-px whitespace-nowrap">Enrolled</AdminTableHeaderCell>
              <AdminTableHeaderCell align="right" className="w-px whitespace-nowrap">
                Paid
              </AdminTableHeaderCell>
            </tr>
          </AdminTableHead>
          <AdminTableBody>
            {data.rows.map((row) => (
              <AdminTableRow key={row.id}>
                <AdminTableCell>
                  <p className="truncate font-medium text-foreground">{row.learner}</p>
                  {row.email && row.email !== row.learner ? (
                    <p className="truncate text-xs text-muted-foreground">{row.email}</p>
                  ) : null}
                  {row.signedUp ? null : (
                    <p className="text-xs text-muted-foreground">
                      {row.unlinked ? "Account not linked" : "Not signed up yet"}
                    </p>
                  )}
                </AdminTableCell>
                <AdminTableCell>
                  <p className="truncate text-foreground">{row.course.title}</p>
                </AdminTableCell>
                <AdminTableCell className="w-px whitespace-nowrap">
                  <Badge variant={row.lifecycle === "COMPLETED" ? "default" : "secondary"}>
                    {STATUS_LABEL[row.lifecycle] ?? row.lifecycle}
                  </Badge>
                </AdminTableCell>
                <AdminTableCell className="w-px whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div className="h-full bg-[#2434E0]" style={{ width: `${row.progressPercent}%` }} />
                    </div>
                    <span className="text-xs tabular-nums text-muted-foreground">{row.progressPercent}%</span>
                  </div>
                </AdminTableCell>
                <AdminTableCell className="w-px whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                  {dateFormat.format(new Date(row.enrolledAt))}
                </AdminTableCell>
                <AdminTableCell align="right" className="w-px whitespace-nowrap tabular-nums font-medium">
                  {row.amountCents > 0 ? (
                    formatPriceCents(row.amountCents, row.currency)
                  ) : row.dueCents > 0 ? (
                    <span className="font-normal text-muted-foreground">
                      {formatPriceCents(row.dueCents, row.currency)} due
                    </span>
                  ) : (
                    <span className="font-normal text-muted-foreground">Free</span>
                  )}
                </AdminTableCell>
              </AdminTableRow>
            ))}
          </AdminTableBody>
        </AdminTable>
      ) : null}

      {data && data.total > 0 ? (
        <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {pageCount > 1
              ? `${first}–${last} of ${data.total} · page ${data.page} of ${pageCount}`
              : `${data.total} result${data.total === 1 ? "" : "s"}`}
          </p>
          {pageCount > 1 ? (
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}
