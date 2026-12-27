"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { percentLabel } from "@/lib/classes";
import { LocalDate } from "@/components/classes/local-date";
import type { ClassGradebookView, GradebookCell, GradebookColumn } from "@/shared/api/classes";

type CourseGroup = { courseId: string; title: string; columns: GradebookColumn[] };
type ColumnScope = "all" | "totals" | "page";

const PAGE_SIZES = [10, 25, 50] as const;
const MODULES_PER_PAGE = 5;

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function groupColumns(columns: GradebookColumn[]): CourseGroup[] {
  const groups: CourseGroup[] = [];
  for (const column of columns) {
    const last = groups[groups.length - 1];
    if (last && last.courseId === column.courseId) last.columns.push(column);
    else groups.push({ courseId: column.courseId, title: column.courseTitle, columns: [column] });
  }
  return groups;
}

function CellView({ cell, kind }: { cell: GradebookCell; kind: GradebookColumn["kind"] }) {
  const isMark = cell.mark !== null;
  const pct = isMark ? cell.mark! : cell.progress;

  return (
    <div className="flex flex-col items-center gap-1">
      {pct !== null ? (
        <>
          <div className="flex items-center gap-1.5">
            <span className={cn("text-xs font-semibold tabular-nums", cell.late && "text-destructive")}>
              {percentLabel(pct)}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {isMark ? (kind === "course" ? "score" : "mark") : "progress"}
            </span>
          </div>
          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className={cn("h-full rounded-full", cell.late ? "bg-destructive" : "bg-[#2434E0]")}
              style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
            />
          </div>
        </>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      )}
      {cell.late ? <Badge variant="destructive" className="text-[10px]">Late</Badge> : null}
    </div>
  );
}

export function GradebookTable({
  classId,
  gradebook,
  organizationId,
}: {
  classId: string;
  gradebook: ClassGradebookView;
  organizationId?: string;
}) {
  const { columns, rows } = gradebook;
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [lateFilter, setLateFilter] = useState<"all" | "late" | "ontrack">("all");
  const [columnScope, setColumnScope] = useState<ColumnScope>(() =>
    columns.length > 6 ? "page" : "all",
  );
  const [modulePage, setModulePage] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  const courseOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of columns) if (!seen.has(c.courseId)) seen.set(c.courseId, c.courseTitle);
    return Array.from(seen.entries()).map(([id, title]) => ({ id, title }));
  }, [columns]);

  const scopedColumns = useMemo(
    () => (courseFilter === "all" ? columns : columns.filter((c) => c.courseId === courseFilter)),
    [columns, courseFilter],
  );

  const moduleOnlyColumns = useMemo(
    () => scopedColumns.filter((c) => c.kind !== "course"),
    [scopedColumns],
  );
  const totalOnlyColumns = useMemo(
    () => scopedColumns.filter((c) => c.kind === "course"),
    [scopedColumns],
  );
  const modulePageCount = Math.max(1, Math.ceil(moduleOnlyColumns.length / MODULES_PER_PAGE));
  const safeModulePage = Math.min(modulePage, modulePageCount);

  const visibleColumns = useMemo(() => {
    if (columnScope === "totals") return totalOnlyColumns.length > 0 ? totalOnlyColumns : scopedColumns;
    if (columnScope === "page" && moduleOnlyColumns.length > MODULES_PER_PAGE) {
      const start = (safeModulePage - 1) * MODULES_PER_PAGE;
      const slice = moduleOnlyColumns.slice(start, start + MODULES_PER_PAGE);
      return [...slice, ...totalOnlyColumns];
    }
    return scopedColumns;
  }, [columnScope, scopedColumns, moduleOnlyColumns, totalOnlyColumns, safeModulePage]);

  const groups = useMemo(() => groupColumns(visibleColumns), [visibleColumns]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      const matchesSearch =
        !q || row.name.toLowerCase().includes(q) || row.email?.toLowerCase().includes(q);
      const matchesLate =
        lateFilter === "all"
          ? true
          : lateFilter === "late"
            ? row.lateCount > 0
            : row.lateCount === 0;
      return matchesSearch && matchesLate;
    });
  }, [rows, search, lateFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  return (
    <section aria-label="Gradebook" className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-4 shadow-[0_1px_2px_rgb(10_15_44/4%)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Shows graded scores when available, otherwise chapter progress. Updated{" "}
            <LocalDate iso={gradebook.generatedAt} withTime />.
          </p>
          {rows.length > 0 ? (
            <a
              href={`/api/v1/teach/classes/${encodeURIComponent(classId)}/gradebook/export`}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0 gap-2")}
            >
              <Download className="size-3.5" /> Export CSV
            </a>
          ) : null}
        </div>

        {rows.length > 0 && columns.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search student..."
                  aria-label="Search gradebook students"
                  className="h-8 w-full rounded-md border border-input bg-background pr-3 pl-8 text-xs text-foreground shadow-xs outline-none focus-visible:border-ring"
                />
              </div>

              {courseOptions.length > 1 ? (
                <select
                  aria-label="Filter by course"
                  value={courseFilter}
                  onChange={(e) => {
                    setCourseFilter(e.target.value);
                    setModulePage(1);
                  }}
                  className="h-8 max-w-48 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none"
                >
                  <option value="all">All courses ({courseOptions.length})</option>
                  {courseOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              ) : null}

              <select
                aria-label="Filter by deadline status"
                value={lateFilter}
                onChange={(e) => {
                  setLateFilter(e.target.value as "all" | "late" | "ontrack");
                  setPage(1);
                }}
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none"
              >
                <option value="all">All students ({rows.length})</option>
                <option value="late">Late only</option>
                <option value="ontrack">On track only</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Gradebook columns view" className="inline-flex rounded-md border border-border bg-background p-0.5">
                {moduleOnlyColumns.length > MODULES_PER_PAGE ? (
                  <button
                    type="button"
                    onClick={() => setColumnScope("page")}
                    className={cn(
                      "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                      columnScope === "page" ? "bg-[#2434E0] text-white" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Modules ({MODULES_PER_PAGE}/view)
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setColumnScope("totals")}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                    columnScope === "totals" ? "bg-[#2434E0] text-white" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Totals only
                </button>
                <button
                  type="button"
                  onClick={() => setColumnScope("all")}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                    columnScope === "all" ? "bg-[#2434E0] text-white" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  All ({scopedColumns.length})
                </button>
              </div>

              {columnScope === "page" && modulePageCount > 1 ? (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={safeModulePage <= 1}
                    onClick={() => setModulePage((p) => Math.max(1, p - 1))}
                    aria-label="Previous modules"
                  >
                    <ChevronLeft className="size-3.5" />
                  </Button>
                  <span className="px-1.5 text-xs tabular-nums text-muted-foreground">
                    Cols {safeModulePage}/{modulePageCount}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={safeModulePage >= modulePageCount}
                    onClick={() => setModulePage((p) => Math.min(modulePageCount, p + 1))}
                    aria-label="Next modules"
                  >
                    <ChevronRight className="size-3.5" />
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {rows.length === 0 || columns.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-card/50 px-6 py-12 text-center">
          <h2 className="text-base font-semibold">{rows.length === 0 ? "No students yet" : "No modules yet"}</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            {rows.length === 0
              ? "Share the join link above. Students appear here as soon as they join."
              : "The courses in this class have no graded items yet."}
          </p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No students match those filters.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)]">
          <div className="max-w-full overflow-x-auto">
            <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="bg-muted/30">
                  <th
                    rowSpan={2}
                    scope="col"
                    className="sticky left-0 z-20 min-w-44 border-b border-r border-border/70 bg-card px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    Student
                  </th>
                  {groups.map((group) => (
                    <th
                      key={group.courseId}
                      scope="colgroup"
                      colSpan={group.columns.length}
                      className="border-b border-r border-border/70 px-4 py-2.5 text-left text-xs font-semibold text-foreground"
                    >
                      {group.title}
                    </th>
                  ))}
                  <th
                    rowSpan={2}
                    scope="col"
                    className="border-b border-border/70 px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    Late
                  </th>
                </tr>
                <tr className="bg-muted/20">
                  {visibleColumns.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className="min-w-24 border-b border-r border-border/70 px-2.5 py-2 text-center text-xs font-medium text-muted-foreground"
                    >
                      <span className="block max-w-32 truncate text-foreground/90" title={column.label}>
                        {column.label}
                      </span>
                      {column.dueAt ? (
                        <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                          Due <LocalDate iso={column.dueAt} />
                        </span>
                      ) : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((row) => {
                  const learnerHref = organizationId
                    ? `/learners/${row.userId}?orgId=${encodeURIComponent(organizationId)}`
                    : `/learners/${row.userId}`;
                  return (
                    <tr key={row.userId} className="hover:bg-muted/20">
                      <th
                        scope="row"
                        className="sticky left-0 z-10 border-b border-r border-border/70 bg-card px-3 py-3 text-left font-medium"
                      >
                        <Link href={learnerHref} className="group flex items-center gap-2.5">
                          <Avatar size="sm">
                            <AvatarFallback className="bg-muted text-[10px] font-medium text-foreground">
                              {initialsFor(row.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <span className="block max-w-40 truncate text-sm font-medium text-foreground group-hover:text-primary group-hover:underline">
                              {row.name}
                            </span>
                            {row.email ? (
                              <span className="block max-w-40 truncate text-xs font-normal text-muted-foreground">
                                {row.email}
                              </span>
                            ) : null}
                          </div>
                        </Link>
                      </th>
                      {groups.map((group) => {
                        const present = group.columns.filter((column) => row.cells[column.key]);
                        if (present.length === 0) {
                          return (
                            <td
                              key={group.courseId}
                              colSpan={group.columns.length}
                              className="border-b border-r border-border/70 bg-muted/10 px-3 py-3 text-center text-xs text-muted-foreground"
                            >
                              Not enrolled
                            </td>
                          );
                        }
                        return group.columns.map((column) => {
                          const cell = row.cells[column.key];
                          return (
                            <td key={column.key} className="border-b border-r border-border/70 px-2.5 py-3 text-center">
                              {cell ? (
                                <CellView cell={cell} kind={column.kind} />
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </td>
                          );
                        });
                      })}
                      <td
                        className={cn(
                          "border-b border-border/70 px-4 py-3 text-center text-sm tabular-nums",
                          row.lateCount > 0 ? "font-semibold text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {row.lateCount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <span className="tabular-nums">
                Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredRows.length)} of{" "}
                {filteredRows.length}
              </span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none"
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size} / page
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="size-3.5" />
                Prev
              </Button>
              <span className="px-2 font-medium tabular-nums text-foreground">
                Page {safePage} of {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
