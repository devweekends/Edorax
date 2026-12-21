"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  LineChart,
  MoreHorizontal,
  RefreshCw,
  Search,
} from "lucide-react";
import { Dot } from "@/components/brand/dot";
import {
  ClassFilterDropdown,
  ClassThumb,
  type ClassFilterOption,
} from "@/components/organizations/class-filter-dropdown";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import { countLabel, organizationErrorText } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import type { OrganizationDetail } from "@/shared/api/organizations";
import type {
  OrgMentorMonitoringView,
  OrgMonitoringAttentionReason,
  OrgMonitoringClassSummary,
  OrgMonitoringLearnerAttention,
} from "@/shared/api/org-mentor-monitoring";

type MonitoringView = "attention" | "classes";
type AttentionFilter = "all" | "waiting" | "overdue" | "quiet";
type SignalTone = "primary" | "overdue" | "muted";

const PAGE_SIZES = [10, 25, 50] as const;

const BTN_SECONDARY =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const BTN_PRIMARY =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[#2434E0] bg-[#2434E0] px-2.5 text-xs font-medium text-white transition-colors hover:bg-[#2434E0]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const HEADER_BTN =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const ATTENTION_FILTERS: ReadonlyArray<{ value: AttentionFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "waiting", label: "Waiting" },
  { value: "overdue", label: "Overdue" },
  { value: "quiet", label: "Quiet 7d+" },
];

type OrgCopy = ReturnType<typeof getOrgCopy>;

function getOrgCopy(company: boolean) {
  return {
    title: company ? "Team monitoring" : "Student monitoring",
    groupOne: company ? "team" : "class",
    groupMany: company ? "teams" : "classes",
    GroupOne: company ? "Team" : "Class",
    GroupMany: company ? "Teams" : "Classes",
    personOne: company ? "employee" : "student",
    personMany: company ? "employees" : "students",
    PersonOne: company ? "Employee" : "Student",
    trainingLabel: company ? "training" : "courses",
  };
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0;
}

function withOrgQuery(href: string, organizationId: string): string {
  const separator = href.includes("?") ? "&" : "?";
  return `${href}${separator}orgId=${encodeURIComponent(organizationId)}`;
}

function orgClassHref(organizationId: string, classId: string): string {
  return `/organizations/${encodeURIComponent(organizationId)}/classes/${encodeURIComponent(classId)}`;
}

function ProgressBar({ percent }: { percent: number }) {
  const safe = clampPercent(percent);
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-valuenow={safe}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-[#2434E0] transition-[width] duration-300"
        style={{ width: `${safe}%` }}
      />
    </div>
  );
}

function SignalText({ tone, children }: { tone: SignalTone; children: ReactNode }) {
  if (tone === "primary") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#2434E0]/25 bg-[#2434E0]/8 px-2 py-0.5 text-xs font-medium text-[#2434E0] dark:border-[#2434E0]/40 dark:bg-[#2434E0]/15 dark:text-[#93A4FF]">
        <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden />
        <span>{children}</span>
      </span>
    );
  }
  if (tone === "overdue") {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
        {children}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-md border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium text-muted-foreground">
      {children}
    </span>
  );
}

function EmptyPanel({
  mood,
  title,
  description,
  action,
}: {
  mood: "cheer" | "sleep";
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-border bg-card px-6 py-10 text-center">
      <Dot mood={mood} size={64} />
      <h3 className="mt-4 text-base font-semibold text-foreground">{title}</h3>
      {description ? <p className="mt-1 max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

function SummaryCell({
  label,
  value,
  meta,
}: {
  label: string;
  value: string | number;
  meta: ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 bg-card p-4">
      <div className="space-y-1.5">
        <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{label}</dt>
        <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{value}</dd>
      </div>
      <div className="space-y-1.5 text-xs">{meta}</div>
    </div>
  );
}

function describeReason(
  reason: OrgMonitoringAttentionReason,
  learner: OrgMonitoringLearnerAttention,
): { label: string; tone: SignalTone } {
  switch (reason) {
    case "pending_review":
      return {
        label: learner.pendingReviews > 1 ? `${learner.pendingReviews} reviews` : "Pending review",
        tone: "primary",
      };
    case "open_help":
      return {
        label: learner.openHelpThreads > 1 ? `${learner.openHelpThreads} help threads` : "Help thread",
        tone: "primary",
      };
    case "overdue":
      return { label: learner.overdueCount > 1 ? `${learner.overdueCount} overdue` : "Overdue", tone: "overdue" };
    case "inactive_7d":
      return { label: learner.inactiveDays !== null ? `Quiet ${learner.inactiveDays}d` : "Quiet 7d+", tone: "muted" };
    case "never_started":
      return { label: "Not started", tone: "muted" };
  }
}

function matchesAttentionFilter(learner: OrgMonitoringLearnerAttention, filter: AttentionFilter): boolean {
  if (filter === "all") return true;
  if (filter === "waiting") return learner.pendingReviews > 0 || learner.openHelpThreads > 0;
  if (filter === "overdue") return learner.overdueCount > 0;
  return learner.reasons.includes("inactive_7d") || learner.reasons.includes("never_started");
}

function ClassHealthCard({
  item,
  coverUrl,
  organizationId,
  copy,
  showTeacher,
  selected,
  onSelectClass,
}: {
  item: OrgMonitoringClassSummary;
  coverUrl?: string | null;
  organizationId: string;
  copy: OrgCopy;
  showTeacher: boolean;
  selected: boolean;
  onSelectClass: (classId: string) => void;
}) {
  const hasSignals =
    item.overdueCount > 0 || item.inactive7dCount > 0 || item.pendingReviews > 0 || item.openHelpThreads > 0;

  return (
    <li
      className={cn(
        "flex flex-col justify-between gap-4 rounded-xl border bg-card p-4 transition-colors",
        selected ? "border-[#2434E0]" : "border-border",
      )}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <ClassThumb name={item.className} coverUrl={coverUrl} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectClass(item.classId)}
                  className="truncate text-left text-sm font-semibold tracking-tight text-foreground hover:text-[#2434E0] focus-visible:outline-none focus-visible:underline"
                >
                  {item.className}
                </button>
                {item.archived ? <span className="text-xs text-muted-foreground">Archived</span> : null}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {showTeacher ? `${item.teacherName} · ` : ""}
                {item.courses.length > 0
                  ? item.courses.map((course) => course.title).join(", ")
                  : `No ${copy.trainingLabel} assigned`}
              </p>
            </div>
          </div>
          <Link href={orgClassHref(organizationId, item.classId)} className={cn(BTN_SECONDARY, "shrink-0")}>
            Open
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              {countLabel(item.learnerCount, copy.personOne, copy.personMany)}
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {clampPercent(item.avgProgress)}% avg progress
            </span>
          </div>
          <ProgressBar percent={item.avgProgress} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {item.pendingReviews > 0 ? (
          <SignalText tone="primary">{countLabel(item.pendingReviews, "pending review", "pending reviews")}</SignalText>
        ) : null}
        {item.openHelpThreads > 0 ? (
          <SignalText tone="primary">{countLabel(item.openHelpThreads, "open question", "open questions")}</SignalText>
        ) : null}
        {item.overdueCount > 0 ? <SignalText tone="overdue">{item.overdueCount} overdue</SignalText> : null}
        {item.inactive7dCount > 0 ? <SignalText tone="muted">{item.inactive7dCount} quiet 7d+</SignalText> : null}
        {!hasSignals ? (
          <SignalText tone="muted">
            {item.learnerCount > 0 ? "On track" : `No ${copy.personMany} enrolled yet`}
          </SignalText>
        ) : null}
      </div>
    </li>
  );
}

function AttentionTable({
  learners,
  totalCount,
  page,
  totalPages,
  pageSize,
  onPageChange,
  onPageSizeChange,
  organizationId,
  memberImages,
  copy,
}: {
  learners: OrgMonitoringLearnerAttention[];
  totalCount: number;
  page: number;
  totalPages: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
  organizationId: string;
  memberImages: Map<string, string | null>;
  copy: OrgCopy;
}) {
  const router = useRouter();

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-sm">
          <thead className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <tr>
              <th scope="col" className="w-[34%] px-4 py-3 text-left font-semibold">{copy.PersonOne}</th>
              <th scope="col" className="w-[22%] px-3 py-3 text-left font-semibold">{copy.GroupOne}</th>
              <th scope="col" className="w-[15%] px-3 py-3 text-left font-semibold">Progress</th>
              <th scope="col" className="w-[21%] px-3 py-3 text-left font-semibold">Needs attention</th>
              <th scope="col" className="w-[8%] px-3 py-3 text-right font-semibold">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {learners.map((learner) => {
              const extraClasses = Math.max(0, learner.classes.length - 1);
              const learnerHref = withOrgQuery(learner.links.learnerHref, organizationId);
              const classHref = orgClassHref(organizationId, learner.classId);
              const avatarSrc = memberImages.get(learner.userId) ?? null;

              return (
                <tr key={learner.userId} className="transition-colors hover:bg-muted/25">
                  <td className="px-4 py-3 align-middle">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar size="default" className="shrink-0">
                        {avatarSrc ? <AvatarImage src={avatarSrc} alt={learner.name} /> : null}
                        <AvatarFallback className="bg-muted text-xs font-medium text-foreground">
                          {initialsFor(learner.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <Link
                          href={learnerHref}
                          className="block truncate font-medium text-foreground hover:text-[#2434E0] hover:underline"
                        >
                          {learner.name}
                        </Link>
                        {learner.email ? (
                          <p className="truncate text-xs text-muted-foreground">{learner.email}</p>
                        ) : null}
                      </div>
                    </div>
                  </td>

                  <td className="px-3 py-3 align-middle">
                    <div className="min-w-0">
                      <Link
                        href={classHref}
                        title={learner.className}
                        className="inline-block max-w-full truncate rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs font-medium text-foreground hover:border-[#2434E0]/40 hover:text-[#2434E0]"
                      >
                        {learner.className}
                      </Link>
                      {extraClasses > 0 ? (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">+{extraClasses} more</p>
                      ) : null}
                    </div>
                  </td>

                  <td className="px-3 py-3 align-middle">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <ProgressBar percent={learner.avgProgress} />
                      </div>
                      <span className="w-8 shrink-0 text-right text-xs font-semibold tabular-nums text-foreground">
                        {clampPercent(learner.avgProgress)}%
                      </span>
                    </div>
                  </td>

                  <td className="px-3 py-3 align-middle">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {learner.reasons.slice(0, 2).map((reason) => {
                        const info = describeReason(reason, learner);
                        return <SignalText key={reason} tone={info.tone}>{info.label}</SignalText>;
                      })}
                      {learner.reasons.length > 2 ? (
                        <span className="text-xs text-muted-foreground">+{learner.reasons.length - 2}</span>
                      ) : null}
                    </div>
                  </td>

                  <td className="px-3 py-3 text-right align-middle">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        type="button"
                        aria-label={`Actions for ${learner.name}`}
                        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                      >
                        <MoreHorizontal className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuGroup>
                          <DropdownMenuLabel className="truncate">{learner.name}</DropdownMenuLabel>
                          <DropdownMenuItem onClick={() => router.push(learnerHref)}>
                            <LineChart className="size-4" />
                            View progress
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => router.push(classHref)}>
                            <ArrowUpRight className="size-4" />
                            Open {copy.groupOne}
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                        {learner.pendingReviews > 0 || learner.openHelpThreads > 0 ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                              {learner.pendingReviews > 0 ? (
                                <DropdownMenuItem
                                  onClick={() =>
                                    router.push(
                                      `/organizations/${encodeURIComponent(organizationId)}?tab=reviews&learnerId=${encodeURIComponent(learner.userId)}`,
                                    )
                                  }
                                >
                                  <ClipboardCheck className="size-4 text-[#2434E0]" />
                                  Review ({learner.pendingReviews})
                                </DropdownMenuItem>
                              ) : null}
                              {learner.openHelpThreads > 0 ? (
                                <DropdownMenuItem
                                  onClick={() =>
                                    router.push(
                                      `/organizations/${encodeURIComponent(organizationId)}?tab=questions&learnerId=${encodeURIComponent(learner.userId)}`,
                                    )
                                  }
                                >
                                  <CircleHelp className="size-4 text-[#2434E0]" />
                                  Questions ({learner.openHelpThreads})
                                </DropdownMenuItem>
                              ) : null}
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
            Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalCount)} of {totalCount}
          </span>
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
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
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
          >
            <ChevronLeft className="size-3.5" />
            Prev
          </Button>
          <span className="px-2 font-medium tabular-nums text-foreground">
            Page {page} of {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          >
            Next
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function OrganizationMonitoring({ detail }: { detail: OrganizationDetail }) {
  const [data, setData] = useState<OrgMentorMonitoringView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [activeView, setActiveView] = useState<MonitoringView>("attention");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [attentionFilter, setAttentionFilter] = useState<AttentionFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    apiFetch<OrgMentorMonitoringView>(
      `/api/v1/organizations/${encodeURIComponent(detail.id)}/monitoring`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((reason) => {
        if (!active || (reason instanceof Error && reason.name === "AbortError")) return;
        setError(organizationErrorText(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [detail.id, reloadTick]);

  function handleRefresh() {
    setLoading(true);
    setError(null);
    setReloadTick((tick) => tick + 1);
  }

  function handleSelectClass(classId: string) {
    setClassFilter(classId);
    setPage(1);
    setActiveView("attention");
  }

  function clearFilters() {
    setSearch("");
    setClassFilter("all");
    setAttentionFilter("all");
    setPage(1);
  }

  const copy = getOrgCopy((data?.organizationType ?? detail.type) === "COMPANY");
  const activeClasses = useMemo(() => (data?.classes ?? []).filter((item) => !item.archived), [data]);
  const archivedClasses = useMemo(() => (data?.classes ?? []).filter((item) => item.archived), [data]);

  const memberImages = useMemo(
    () => new Map(detail.members.map((member) => [member.userId, member.image ?? null])),
    [detail.members],
  );

  const coverByClassId = useMemo(
    () =>
      new Map(
        detail.classes.map((cls) => [cls.id, cls.courses.find((c) => Boolean(c.coverUrl))?.coverUrl ?? null]),
      ),
    [detail.classes],
  );

  const classFilterOptions = useMemo<ClassFilterOption[]>(() => {
    if (!data) return [];
    return data.classes.map((cls) => ({
      id: cls.classId,
      name: cls.className,
      teacherName: cls.teacherName,
      count: cls.learnerCount,
      coverUrl: coverByClassId.get(cls.classId) ?? null,
    }));
  }, [data, coverByClassId]);

  const searchAndClassFiltered = useMemo(() => {
    if (!data) return [];
    const query = search.trim().toLowerCase();
    return data.learners.filter((learner) => {
      if (classFilter !== "all" && !learner.classes.some((cls) => cls.id === classFilter)) return false;
      if (query) {
        const nameMatch = learner.name.toLowerCase().includes(query);
        const emailMatch = learner.email ? learner.email.toLowerCase().includes(query) : false;
        if (!nameMatch && !emailMatch) return false;
      }
      return true;
    });
  }, [data, classFilter, search]);

  const reasonCounts = useMemo(() => {
    return {
      all: searchAndClassFiltered.length,
      waiting: searchAndClassFiltered.filter((l) => matchesAttentionFilter(l, "waiting")).length,
      overdue: searchAndClassFiltered.filter((l) => matchesAttentionFilter(l, "overdue")).length,
      quiet: searchAndClassFiltered.filter((l) => matchesAttentionFilter(l, "quiet")).length,
    };
  }, [searchAndClassFiltered]);

  const filteredLearners = useMemo(
    () => searchAndClassFiltered.filter((learner) => matchesAttentionFilter(learner, attentionFilter)),
    [searchAndClassFiltered, attentionFilter],
  );

  const totalPages = Math.max(1, Math.ceil(filteredLearners.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedLearners = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredLearners.slice(start, start + pageSize);
  }, [filteredLearners, safePage, pageSize]);

  const hasActiveFilters = search.trim().length > 0 || classFilter !== "all" || attentionFilter !== "all";
  const viewerRole = data?.viewerRole ?? (detail.viewerRole === "ADMIN" ? "ADMIN" : "MENTOR");
  const summary = data?.summary;
  const waitingTotal = (summary?.pendingReviews ?? 0) + (summary?.openHelpThreads ?? 0);
  const classesTabHref = `/organizations/${encodeURIComponent(detail.id)}?tab=classes`;

  return (
    <section aria-label="Monitoring" className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">{copy.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {viewerRole === "ADMIN"
              ? `Live triage list of ${copy.personMany} who are waiting on feedback, overdue, or inactive.`
              : `Live triage list of ${copy.personMany} needing attention across the ${copy.groupMany} you lead.`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link href={`/organizations/${encodeURIComponent(detail.id)}?tab=reviews`} className={HEADER_BTN}>
            <ClipboardCheck className="size-4 text-[#2434E0]" aria-hidden />
            <span>Review queue</span>
            {summary && summary.pendingReviews > 0 ? (
              <span className="font-semibold tabular-nums text-[#2434E0]">({summary.pendingReviews})</span>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className={cn(HEADER_BTN, "disabled:opacity-50")}
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} aria-hidden />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-card px-4 py-3 text-sm text-destructive"
        >
          <span>{error}</span>
          <button type="button" onClick={handleRefresh} className={BTN_SECONDARY}>
            Try again
          </button>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="space-y-4" aria-busy="true">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-28 bg-card p-4">
                <div className="h-3 w-20 rounded bg-muted" />
                <div className="mt-3 h-6 w-14 rounded bg-muted" />
              </div>
            ))}
          </div>
          <div className="h-56 rounded-xl border border-border bg-card p-5" />
        </div>
      ) : null}

      {data && summary ? (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
            <SummaryCell
              label="Average progress"
              value={`${clampPercent(summary.avgProgress)}%`}
              meta={
                <>
                  <ProgressBar percent={summary.avgProgress} />
                  <p className="text-muted-foreground">
                    {countLabel(summary.learnerCount, copy.personOne, copy.personMany)} across{" "}
                    {countLabel(summary.classCount, copy.groupOne, copy.groupMany)}
                  </p>
                </>
              }
            />

            <SummaryCell
              label="Waiting on mentor"
              value={waitingTotal}
              meta={
                waitingTotal > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {summary.pendingReviews > 0 ? (
                      <SignalText tone="primary">{countLabel(summary.pendingReviews, "review", "reviews")}</SignalText>
                    ) : null}
                    {summary.openHelpThreads > 0 ? (
                      <SignalText tone="primary">
                        {countLabel(summary.openHelpThreads, "help thread", "help threads")}
                      </SignalText>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-muted-foreground">All caught up</p>
                )
              }
            />

            <SummaryCell
              label={`Overdue ${copy.trainingLabel}`}
              value={summary.overdueCount}
              meta={
                summary.overdueCount > 0 ? (
                  <SignalText tone="overdue">
                    {countLabel(summary.overdueCount, copy.personOne, copy.personMany)} overdue
                  </SignalText>
                ) : (
                  <p className="text-muted-foreground">No overdue deadlines</p>
                )
              }
            />

            <SummaryCell
              label="Quiet 7d+"
              value={summary.inactive7dCount}
              meta={
                <p className="text-muted-foreground">
                  {summary.inactive7dCount > 0
                    ? `${countLabel(summary.inactive7dCount, copy.personOne, copy.personMany)} inactive`
                    : "Active recently"}
                </p>
              }
            />
          </dl>

          {data.classes.length === 0 ? (
            <EmptyPanel
              mood="sleep"
              title={`No ${copy.groupMany} to monitor yet`}
              description={
                viewerRole === "ADMIN"
                  ? `Create a ${copy.groupOne} and enroll ${copy.personMany} to see alerts here.`
                  : `You are not leading any ${copy.groupMany} in this organization yet.`
              }
              action={
                <Link href={classesTabHref} className={cn(BTN_PRIMARY, "h-9 px-4 text-sm")}>
                  Open {copy.GroupMany}
                </Link>
              }
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Monitoring view"
                  className="inline-flex overflow-hidden rounded-lg border border-border bg-card"
                >
                  {(
                    [
                      { id: "attention", label: "Needs attention", count: data.learners.length },
                      { id: "classes", label: copy.GroupMany, count: data.classes.length },
                    ] as const
                  ).map((tab, idx) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={activeView === tab.id}
                      onClick={() => setActiveView(tab.id)}
                      className={cn(
                        "inline-flex h-9 items-center gap-1.5 px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        idx > 0 && "border-l border-border",
                        activeView === tab.id
                          ? "bg-[#2434E0] text-white"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      <span>{tab.label}</span>
                      <span className={cn("tabular-nums", activeView === tab.id ? "text-white/80" : "text-muted-foreground")}>
                        ({tab.count})
                      </span>
                    </button>
                  ))}
                </div>

                {activeView === "classes" && classFilter !== "all" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setClassFilter("all");
                      setPage(1);
                    }}
                    className="text-xs font-medium text-[#2434E0] hover:underline"
                  >
                    Clear {copy.groupOne} filter
                  </button>
                ) : null}
              </div>

              {activeView === "attention" ? (
                data.learners.length === 0 ? (
                  <EmptyPanel
                    mood="cheer"
                    title={`All ${copy.personMany} are on track`}
                    description={`No overdue ${copy.trainingLabel}, waiting reviews, open help threads, or extended inactivity right now.`}
                    action={
                      <button
                        type="button"
                        onClick={() => setActiveView("classes")}
                        className={cn(BTN_SECONDARY, "h-9 px-4 text-sm")}
                      >
                        View {copy.groupMany}
                      </button>
                    }
                  />
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="relative min-w-[200px] flex-1">
                          <Search
                            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                            aria-hidden
                          />
                          <input
                            type="search"
                            aria-label={`Search ${copy.personMany}`}
                            value={search}
                            onChange={(event) => {
                              setSearch(event.target.value);
                              setPage(1);
                            }}
                            placeholder={`Search ${copy.personOne} by name or email...`}
                            className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-[#2434E0] focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>

                        {data.classes.length > 1 ? (
                          <ClassFilterDropdown
                            value={classFilter}
                            allValue="all"
                            onChange={(nextClassId) => {
                              setClassFilter(nextClassId);
                              setPage(1);
                            }}
                            classes={classFilterOptions}
                            allTitle={`All ${copy.groupMany}`}
                            allSubtitle={`${data.learners.length} ${data.learners.length === 1 ? copy.personOne : copy.personMany} needing attention`}
                            groupSingular={copy.groupOne}
                            groupPlural={copy.groupMany}
                            countWord={copy.personOne}
                          />
                        ) : null}

                        {hasActiveFilters ? (
                          <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                            Reset
                          </Button>
                        ) : null}
                      </div>

                      <div
                        role="group"
                        aria-label="Filter attention reasons"
                        className="flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5"
                      >
                        {ATTENTION_FILTERS.map((option) => {
                          const active = attentionFilter === option.value;
                          const count = reasonCounts[option.value];
                          return (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => {
                                setAttentionFilter(option.value);
                                setPage(1);
                              }}
                              aria-pressed={active}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                active
                                  ? "border-[#2434E0] bg-[#2434E0] text-white"
                                  : "border-border bg-background text-muted-foreground hover:text-foreground",
                              )}
                            >
                              <span>{option.label}</span>
                              <span className={cn("tabular-nums", active ? "text-white/80" : "text-muted-foreground")}>
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {filteredLearners.length === 0 ? (
                      <EmptyPanel
                        mood="sleep"
                        title={`No ${copy.personMany} match this filter`}
                        description={`Try clearing your search, switching ${copy.groupOne}, or choosing All reasons.`}
                        action={
                          <button type="button" onClick={clearFilters} className={cn(BTN_SECONDARY, "h-9 px-4 text-sm")}>
                            Clear filters
                          </button>
                        }
                      />
                    ) : (
                      <AttentionTable
                        learners={pagedLearners}
                        totalCount={filteredLearners.length}
                        page={safePage}
                        totalPages={totalPages}
                        pageSize={pageSize}
                        onPageChange={setPage}
                        onPageSizeChange={(nextSize) => {
                          setPageSize(nextSize);
                          setPage(1);
                        }}
                        organizationId={detail.id}
                        memberImages={memberImages}
                        copy={copy}
                      />
                    )}
                  </div>
                )
              ) : (
                <div className="space-y-4">
                  {activeClasses.length > 0 ? (
                    <ul className="grid gap-3 md:grid-cols-2">
                      {activeClasses.map((item) => (
                        <ClassHealthCard
                          key={item.classId}
                          item={item}
                          coverUrl={coverByClassId.get(item.classId) ?? null}
                          organizationId={detail.id}
                          copy={copy}
                          showTeacher={viewerRole === "ADMIN"}
                          selected={classFilter === item.classId}
                          onSelectClass={handleSelectClass}
                        />
                      ))}
                    </ul>
                  ) : (
                    <EmptyPanel
                      mood="sleep"
                      title={`No active ${copy.groupMany}`}
                      description={`Archived ${copy.groupMany} are listed below.`}
                      action={
                        <Link href={classesTabHref} className={cn(BTN_SECONDARY, "h-9 px-4 text-sm")}>
                          Open {copy.GroupMany}
                        </Link>
                      }
                    />
                  )}

                  {archivedClasses.length > 0 ? (
                    <details open={activeClasses.length === 0} className="rounded-xl border border-border bg-card">
                      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-foreground">
                        Archived {copy.groupMany} ({archivedClasses.length})
                      </summary>
                      <ul className="grid gap-3 border-t border-border p-4 md:grid-cols-2">
                        {archivedClasses.map((item) => (
                          <ClassHealthCard
                            key={item.classId}
                            item={item}
                            coverUrl={coverByClassId.get(item.classId) ?? null}
                            organizationId={detail.id}
                            copy={copy}
                            showTeacher={viewerRole === "ADMIN"}
                            selected={classFilter === item.classId}
                            onSelectClass={handleSelectClass}
                          />
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
