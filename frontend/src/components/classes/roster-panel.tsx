"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, LineChart, MoreHorizontal, Search, Trash2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { apiFetch } from "@/lib/api-client";
import { ENROLLMENT_LABEL, errorText, percentLabel } from "@/lib/classes";
import { LocalDate } from "@/components/classes/local-date";
import type { ClassEnrollmentState, TeachClassDetail } from "@/shared/api/classes";

function stateText(state: ClassEnrollmentState, percent: number): string {
  return state === "active" ? `Active, ${percentLabel(percent)}` : ENROLLMENT_LABEL[state];
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

const PAGE_SIZES = [10, 25, 50] as const;

export function RosterPanel({
  detail,
  organizationId,
}: {
  detail: TeachClassDetail;
  organizationId?: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "completed">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return detail.members.filter((m) => {
      const matchesSearch = !q || m.name.toLowerCase().includes(q) || m.email?.toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === "all"
          ? true
          : m.courses.some((c) => c.state === statusFilter);
      return matchesSearch && matchesStatus;
    });
  }, [detail.members, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(visibleMembers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedMembers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return visibleMembers.slice(start, start + pageSize);
  }, [visibleMembers, safePage, pageSize]);

  const remove = async (userId: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch<void>(
        `/api/v1/teach/classes/${encodeURIComponent(detail.id)}/members/${encodeURIComponent(userId)}`,
        { method: "DELETE" },
      );
      setConfirming(null);
      router.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (detail.members.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed bg-card/50 px-6 py-12 text-center">
        <h2 className="text-base font-semibold">No students yet</h2>
        <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
          Share the join link at the top of this page. Students appear here when they join.
        </p>
      </div>
    );
  }

  return (
    <section aria-label="Students" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {visibleMembers.length} of {detail.members.length}{" "}
          {detail.members.length === 1 ? "student" : "students"}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search student..."
              aria-label="Search students"
              className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-8 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>
          <select
            aria-label="Filter by student status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as "all" | "active" | "completed");
              setPage(1);
            }}
            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm text-foreground shadow-xs outline-none"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {visibleMembers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No students match that search.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)]">
          <table className="w-full min-w-[660px] text-left text-sm">
            <thead className="border-b border-border/70 bg-muted/30 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Student</th>
                <th className="px-3 py-3">Course progress</th>
                <th className="px-3 py-3">Joined</th>
                <th className="w-16 px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {pagedMembers.map((member) => {
                const learnerHref = organizationId
                  ? `/learners/${member.userId}?orgId=${encodeURIComponent(organizationId)}`
                  : `/learners/${member.userId}`;
                const isConfirming = confirming === member.userId;

                return (
                  <Fragment key={member.userId}>
                    <tr className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar size="default">
                            {member.image ? <AvatarImage src={member.image} alt={member.name} /> : null}
                            <AvatarFallback className="bg-muted text-xs font-medium text-foreground">
                              {initialsFor(member.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => router.push(learnerHref)}
                              className="truncate text-left font-medium text-foreground hover:text-primary hover:underline"
                            >
                              {member.name}
                            </button>
                            {member.email ? (
                              <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <ul className="space-y-1.5">
                          {detail.courses.map((course) => {
                            const progress = member.courses.find((c) => c.courseId === course.id);
                            const state = progress?.state ?? "not-enrolled";
                            const pct = Math.round(progress?.percentComplete ?? 0);
                            return (
                              <li key={course.id} className="flex flex-wrap items-center gap-2.5 text-xs">
                                <span className="max-w-44 truncate text-muted-foreground">{course.title}</span>
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted" aria-hidden>
                                    <div className="h-full bg-[#2434E0]" style={{ width: `${pct}%` }} />
                                  </div>
                                  <Badge
                                    variant={
                                      state === "payment-required"
                                        ? "destructive"
                                        : state === "completed"
                                          ? "default"
                                          : "secondary"
                                    }
                                  >
                                    {stateText(state, pct)}
                                  </Badge>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-xs text-muted-foreground">
                        <LocalDate iso={member.joinedAt} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            type="button"
                            aria-label={`Actions for ${member.name}`}
                            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                          >
                            <MoreHorizontal className="size-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuGroup>
                              <DropdownMenuLabel>{member.name}</DropdownMenuLabel>
                              <DropdownMenuItem onClick={() => router.push(learnerHref)}>
                                <LineChart className="size-4" />
                                View progress
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setConfirming(member.userId)}
                            >
                              <Trash2 className="size-4" />
                              Remove from class
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                    {isConfirming ? (
                      <tr>
                        <td colSpan={4} className="bg-destructive/5 px-4 py-3">
                          <div
                            role="alertdialog"
                            aria-label={`Remove ${member.name}`}
                            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <p className="text-sm text-foreground">
                              Remove {member.name} from this class? They keep their course progress and can join again with the link.
                            </p>
                            <div className="flex shrink-0 gap-2">
                              <Button
                                type="button"
                                variant="destructive"
                                size="xs"
                                loading={busy}
                                disabled={busy}
                                onClick={() => void remove(member.userId)}
                              >
                                Yes, remove
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled={busy}
                                onClick={() => setConfirming(null)}
                              >
                                Keep
                              </Button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <span className="tabular-nums">
                Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, visibleMembers.length)} of{" "}
                {visibleMembers.length}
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
