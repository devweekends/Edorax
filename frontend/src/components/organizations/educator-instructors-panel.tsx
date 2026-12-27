"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  GraduationCap,
  MoreHorizontal,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { countLabel, organizationClassHref, organizationHref } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import { Dot } from "@/components/brand/dot";
import {
  ClassFilterDropdown,
  ClassThumb,
  type ClassFilterOption,
} from "@/components/organizations/class-filter-dropdown";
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
import type { EducatorOrgDashboardView } from "@/shared/api/org-educator-dashboard";
import type { OrganizationDetail } from "@/shared/api/organizations";

type QueueFilter = "all" | "leading" | "queue";
const PAGE_SIZES = [10, 25, 50] as const;

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function EducatorInstructorsPanel({ detail }: { detail: OrganizationDetail }) {
  const router = useRouter();
  const [state, setState] = useState<{
    orgId: string | null;
    data: EducatorOrgDashboardView | null;
    error: string | null;
  }>({ orgId: null, data: null, error: null });
  const [search, setSearch] = useState("");
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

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
            error: err instanceof Error ? err.message : "Could not load instructor workload.",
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

  const memberImages = useMemo(
    () => new Map(detail.members.map((m) => [m.userId, m.image ?? null])),
    [detail.members],
  );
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

  const instructors = useMemo(() => data?.instructors ?? [], [data]);

  const searchAndClassFiltered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return instructors.filter((inst) => {
      if (classFilter !== "all" && !(inst.classes ?? []).some((cls) => cls.id === classFilter)) {
        return false;
      }
      if (query) {
        const nameMatch = inst.name.toLowerCase().includes(query);
        const emailMatch = inst.email.toLowerCase().includes(query);
        const classMatch = (inst.classes ?? []).some((cls) => cls.name.toLowerCase().includes(query));
        if (!nameMatch && !emailMatch && !classMatch) return false;
      }
      return true;
    });
  }, [instructors, search, classFilter]);

  const tabCounts = useMemo(
    () => ({
      all: searchAndClassFiltered.length,
      leading: searchAndClassFiltered.filter((i) => i.classCount > 0).length,
      queue: searchAndClassFiltered.filter((i) => i.pendingReviews + i.openHelpThreads > 0).length,
    }),
    [searchAndClassFiltered],
  );

  const filteredInstructors = useMemo(() => {
    if (queueFilter === "leading") return searchAndClassFiltered.filter((i) => i.classCount > 0);
    if (queueFilter === "queue") return searchAndClassFiltered.filter((i) => i.pendingReviews + i.openHelpThreads > 0);
    return searchAndClassFiltered;
  }, [searchAndClassFiltered, queueFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredInstructors.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedInstructors = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredInstructors.slice(start, start + pageSize);
  }, [filteredInstructors, safePage, pageSize]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading instructors">
        <div className="h-24 rounded-xl border border-border bg-card p-6" />
        <div className="h-56 rounded-xl border border-border bg-card p-6" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <p role="alert" className="rounded-xl border border-border bg-card p-6 text-sm text-destructive">
        {error ?? "Could not load instructors."}
      </p>
    );
  }

  const totalClassesLed = instructors.reduce((sum, inst) => sum + inst.classCount, 0);
  const leadingInstructors = instructors.filter((inst) => inst.classCount > 0).length;
  const totalClassLearners = data.analytics?.summary.classLearners ?? detail.stats.learners;
  const totalReviews = instructors.reduce((sum, inst) => sum + inst.pendingReviews, 0);
  const totalQuestions = instructors.reduce((sum, inst) => sum + inst.openHelpThreads, 0);
  const hasFilters = search.trim().length > 0 || classFilter !== "all" || queueFilter !== "all";

  return (
    <section aria-label="Instructors" className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Instructors</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Teaching assignments, class student counts, and pending review queues across your faculty.
          </p>
        </div>

        <Link
          href={`${baseHref}?tab=invites`}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#2434E0] px-3.5 text-sm font-medium text-white transition-colors hover:bg-[#2434E0]/90"
        >
          <UserPlus className="size-4" aria-hidden />
          <span>Invite instructor</span>
        </Link>
      </header>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
        <div className="flex flex-col justify-between gap-2 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Faculty</dt>
            <Users className="size-4 text-muted-foreground" aria-hidden />
          </div>
          <div>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{instructors.length}</dd>
            <p className="mt-1 text-xs text-muted-foreground">{leadingInstructors} leading active classes</p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-2 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Classes led</dt>
            <BookOpen className="size-4 text-muted-foreground" aria-hidden />
          </div>
          <div>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{totalClassesLed}</dd>
            <p className="mt-1 text-xs text-muted-foreground">
              {countLabel(data.cohorts.length, "active cohort", "active cohorts")}
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-2 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Class students</dt>
            <GraduationCap className="size-4 text-muted-foreground" aria-hidden />
          </div>
          <div>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{totalClassLearners}</dd>
            <p className="mt-1 text-xs text-muted-foreground">Enrolled across led classes</p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-2 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Open queue</dt>
            <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden />
          </div>
          <div>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {totalReviews + totalQuestions}
            </dd>
            <p className="mt-1 text-xs text-muted-foreground">
              {countLabel(totalReviews, "review", "reviews")} · {countLabel(totalQuestions, "question", "questions")}
            </p>
          </div>
        </div>
      </dl>

      {instructors.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <Dot mood="wave" size={72} />
          <p className="mt-3 text-sm font-semibold text-foreground">No instructors yet</p>
          <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
            Invite mentors to teach cohorts, grade student submissions, and answer questions.
          </p>
          <Link
            href={`${baseHref}?tab=invites`}
            className="mt-4 inline-flex h-9 items-center rounded-md bg-[#2434E0] px-4 text-sm font-medium text-white hover:bg-[#2434E0]/90"
          >
            Invite an instructor
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[200px] flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Search instructor by name, email, or class..."
                  aria-label="Search instructors"
                  className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-9 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-[#2434E0] focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              {classOptions.length > 0 ? (
                <ClassFilterDropdown
                  value={classFilter}
                  allValue="all"
                  onChange={(next) => {
                    setClassFilter(next);
                    setPage(1);
                  }}
                  classes={classOptions}
                  allTitle="All classes"
                  allSubtitle={`${classOptions.length} active classes`}
                  groupSingular="class"
                  groupPlural="classes"
                  countWord="student"
                />
              ) : null}

              {hasFilters ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setClassFilter("all");
                    setQueueFilter("all");
                    setPage(1);
                  }}
                >
                  Reset
                </Button>
              ) : null}
            </div>

            <div
              role="tablist"
              aria-label="Instructor filter"
              className="flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5"
            >
              {(
                [
                  { id: "all", label: "All faculty", count: tabCounts.all },
                  { id: "leading", label: "Leading classes", count: tabCounts.leading },
                  { id: "queue", label: "Has open queue", count: tabCounts.queue },
                ] as const
              ).map((tab) => {
                const active = queueFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setQueueFilter(tab.id);
                      setPage(1);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-medium transition-colors",
                      active
                        ? "border-[#2434E0] bg-[#2434E0] text-white"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className={cn("tabular-nums", active ? "text-white/80" : "text-muted-foreground")}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredInstructors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
              <p className="text-sm font-medium text-foreground">No instructors match those filters</p>
              <p className="mt-1 text-xs text-muted-foreground">Try clearing your search or class filter.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="overflow-x-auto">
                <table className="w-full table-fixed border-collapse text-left text-sm">
                  <thead className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    <tr>
                      <th scope="col" className="w-[31%] px-4 py-3 font-semibold">Instructor</th>
                      <th scope="col" className="w-[27%] px-3 py-3 font-semibold">Assigned classes</th>
                      <th scope="col" className="w-[12%] px-3 py-3 text-right font-semibold">Students</th>
                      <th scope="col" className="w-[14%] px-3 py-3 font-semibold">Avg progress</th>
                      <th scope="col" className="w-[10%] px-3 py-3 font-semibold">Queue</th>
                      <th scope="col" className="w-[6%] px-3 py-3 text-right font-semibold">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagedInstructors.map((inst) => {
                      const avatarSrc = inst.image ?? memberImages.get(inst.userId) ?? null;
                      const assignedClasses = inst.classes ?? [];
                      const studentCount = inst.classLearnerCount ?? inst.learnerCount;
                      const avgProg = inst.avgProgressPercent ?? 0;
                      const primaryClass = assignedClasses[0] ?? null;

                      return (
                        <tr key={inst.userId} className="transition-colors hover:bg-muted/25">
                          <td className="px-4 py-3.5 align-middle">
                            <div className="flex min-w-0 items-center gap-3">
                              <Avatar size="default" className="shrink-0">
                                {avatarSrc ? <AvatarImage src={avatarSrc} alt={inst.name} /> : null}
                                <AvatarFallback className="bg-muted text-xs font-medium text-foreground">
                                  {initialsFor(inst.name)}
                                </AvatarFallback>
                              </Avatar>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate font-medium text-foreground">{inst.name}</span>
                                  <Badge
                                    variant={inst.role === "ADMIN" ? "default" : "secondary"}
                                    className="shrink-0 px-1.5 py-0 text-[10px]"
                                  >
                                    {inst.role === "ADMIN" ? "Admin" : "Mentor"}
                                  </Badge>
                                </div>
                                <p className="truncate text-xs text-muted-foreground">{inst.email}</p>
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3.5 align-middle">
                            {assignedClasses.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {assignedClasses.slice(0, 2).map((cls) => (
                                  <Link
                                    key={cls.id}
                                    href={organizationClassHref(detail.id, cls.id)}
                                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-[#2434E0]/40 hover:text-[#2434E0]"
                                  >
                                    <ClassThumb
                                      name={cls.name}
                                      coverUrl={cls.coverUrl ?? coverByClassId.get(cls.id) ?? null}
                                      size="sm"
                                    />
                                    <span className="truncate">{cls.name}</span>
                                  </Link>
                                ))}
                                {assignedClasses.length > 2 ? (
                                  <span className="inline-flex items-center rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
                                    +{assignedClasses.length - 2}
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">No class assigned</span>
                            )}
                          </td>

                          <td className="px-3 py-3.5 text-right align-middle">
                            <span className="font-semibold tabular-nums text-foreground">{studentCount}</span>
                          </td>

                          <td className="px-3 py-3.5 align-middle">
                            {assignedClasses.length > 0 ? (
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                                  <div
                                    className="h-full rounded-full bg-[#2434E0]"
                                    style={{ width: `${Math.min(100, Math.max(0, avgProg))}%` }}
                                  />
                                </div>
                                <span className="w-8 shrink-0 text-right text-xs font-semibold tabular-nums text-foreground">
                                  {avgProg}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>

                          <td className="px-3 py-3.5 align-middle">
                            {inst.pendingReviews + inst.openHelpThreads > 0 ? (
                              <div className="flex flex-col gap-1">
                                {inst.pendingReviews > 0 ? (
                                  <Link
                                    href={`${baseHref}?tab=reviews`}
                                    className="inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-md border border-[#2434E0]/25 bg-[#2434E0]/8 px-2 py-0.5 text-xs font-medium text-[#2434E0] hover:bg-[#2434E0]/15 dark:text-[#93A4FF]"
                                  >
                                    {inst.pendingReviews} rev
                                  </Link>
                                ) : null}
                                {inst.openHelpThreads > 0 ? (
                                  <Link
                                    href={`${baseHref}?tab=questions`}
                                    className="inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
                                  >
                                    {inst.openHelpThreads} help
                                  </Link>
                                ) : null}
                              </div>
                            ) : (
                              <span className="inline-flex whitespace-nowrap rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
                                Clear
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-3.5 text-right align-middle">
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                type="button"
                                aria-label={`Actions for ${inst.name}`}
                                className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                              >
                                <MoreHorizontal className="size-4" />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                <DropdownMenuGroup>
                                  <DropdownMenuLabel className="truncate">{inst.name}</DropdownMenuLabel>
                                  {primaryClass ? (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        router.push(organizationClassHref(detail.id, primaryClass.id))
                                      }
                                    >
                                      <ArrowUpRight className="size-4" />
                                      Open {primaryClass.name}
                                    </DropdownMenuItem>
                                  ) : null}
                                  <DropdownMenuItem onClick={() => router.push(`${baseHref}?tab=people`)}>
                                    <Users className="size-4" />
                                    View in People
                                  </DropdownMenuItem>
                                </DropdownMenuGroup>
                                {inst.pendingReviews > 0 ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuGroup>
                                      <DropdownMenuItem onClick={() => router.push(`${baseHref}?tab=reviews`)}>
                                        <ClipboardCheck className="size-4 text-[#2434E0]" />
                                        Review queue ({inst.pendingReviews})
                                      </DropdownMenuItem>
                                    </DropdownMenuGroup>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
                <div className="flex items-center gap-3">
                  <span className="tabular-nums">
                    Showing {(safePage - 1) * pageSize + 1}–
                    {Math.min(safePage * pageSize, filteredInstructors.length)} of {filteredInstructors.length}
                  </span>
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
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
        </div>
      )}
    </section>
  );
}
