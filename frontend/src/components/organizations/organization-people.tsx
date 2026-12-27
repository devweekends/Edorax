"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LineChart,
  LogOut,
  MoreHorizontal,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
  Users,
} from "lucide-react";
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
import { APPROVAL_SENT_MESSAGE, isHeldForApproval, organizationErrorText, organizationRoleLabel } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import { LocalDate } from "@/components/classes/local-date";
import type { OrganizationDetail, OrganizationMemberRow, OrganizationRole } from "@/shared/api/organizations";

type Pending = { kind: "remove" | "role" | "leave"; userId: string; role?: OrganizationRole };

const PAGE_SIZES = [10, 25, 50] as const;

const CLASS_SHADES = [
  "bg-[#2434E0]",
  "bg-[#1E293B]",
  "bg-[#312E81]",
  "bg-[#0F766E]",
] as const;

function classShade(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return CLASS_SHADES[Math.abs(hash) % CLASS_SHADES.length]!;
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function OrganizationPeople({ detail, viewerId }: { detail: OrganizationDetail; viewerId: string }) {
  const router = useRouter();
  const isAdmin = detail.viewerRole === "ADMIN";
  const canInspectLearners = isAdmin || detail.viewerRole === "MENTOR";
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<OrganizationRole | "ALL">("LEARNER");
  const [classFilter, setClassFilter] = useState<string>("ALL");
  const [classSearch, setClassSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  const base = `/api/v1/organizations/${encodeURIComponent(detail.id)}/members`;
  const activeClasses = useMemo(() => detail.classes.filter((c) => !c.archived), [detail.classes]);
  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return activeClasses;
    return activeClasses.filter(
      (c) => c.name.toLowerCase().includes(q) || c.teacher.name.toLowerCase().includes(q),
    );
  }, [activeClasses, classSearch]);
  const classNameMap = useMemo(
    () => new Map(detail.classes.map((c) => [c.id, c.name])),
    [detail.classes],
  );
  const openClassIds = useMemo(
    () => new Set(detail.classes.filter((c) => c.canOpen).map((c) => c.id)),
    [detail.classes],
  );

  const roleCounts = useMemo(() => {
    const counts: Record<OrganizationRole | "ALL", number> = {
      ALL: detail.members.length,
      LEARNER: 0,
      MENTOR: 0,
      ADMIN: 0,
    };
    for (const m of detail.members) counts[m.role] += 1;
    return counts;
  }, [detail.members]);

  const roleTabs: Array<{ key: OrganizationRole | "ALL"; label: string }> = [
    { key: "LEARNER", label: detail.type === "COMPANY" ? "Employees" : "Students" },
    { key: "MENTOR", label: "Instructors" },
    { key: "ADMIN", label: "Admins" },
    { key: "ALL", label: "All" },
  ];

  const visibleMembers = useMemo(
    () =>
      detail.members.filter((member) => {
        const needle = search.trim().toLowerCase();
        const matchesSearch =
          !needle ||
          member.name.toLowerCase().includes(needle) ||
          member.email?.toLowerCase().includes(needle);
        const matchesRole = roleFilter === "ALL" || member.role === roleFilter;
        const memberClassIds = member.classIds ?? [];
        const matchesClass =
          classFilter === "ALL"
            ? true
            : classFilter === "UNASSIGNED"
              ? memberClassIds.length === 0
              : memberClassIds.includes(classFilter);
        return matchesSearch && matchesRole && matchesClass;
      }),
    [detail.members, search, roleFilter, classFilter],
  );

  const totalPages = Math.max(1, Math.ceil(visibleMembers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedMembers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return visibleMembers.slice(start, start + pageSize);
  }, [visibleMembers, safePage, pageSize]);

  const hasActiveFilters = search.trim().length > 0 || classFilter !== "ALL";

  const run = async (work: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
      setPending(null);
      if (after) after();
      else router.refresh();
    } catch (e) {
      setError(organizationErrorText(e));
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmText = (member: OrganizationMemberRow, item: Pending): string => {
    if (item.kind === "leave") {
      return "Leave this organisation? You will lose access to its classes. An admin can invite you again.";
    }
    if (item.kind === "role") {
      return `Change ${member.name}'s role to ${organizationRoleLabel(item.role ?? member.role, detail.type)}?`;
    }
    return `Remove ${member.name} from this organisation? Their classes stay in the organisation and you can still open them.`;
  };

  const confirmed = (member: OrganizationMemberRow, item: Pending) => {
    const url = `${base}/${encodeURIComponent(member.userId)}`;
    const report = (data: unknown) => {
      if (isHeldForApproval(data)) setNotice(APPROVAL_SENT_MESSAGE);
    };
    if (item.kind === "role") {
      return run(() => apiFetch<unknown>(url, { method: "PATCH", json: { role: item.role } }).then(report));
    }
    if (item.kind === "leave") {
      return run(() => apiFetch<void>(url, { method: "DELETE" }), () => router.push("/organizations"));
    }
    return run(() => apiFetch<unknown>(url, { method: "DELETE" }).then(report));
  };

  const memberLabel = detail.type === "COMPANY" ? "Employee" : "Student";
  const groupLabel = detail.type === "COMPANY" ? "Teams" : "Classes";
  const groupSingular = detail.type === "COMPANY" ? "team" : "class";

  return (
    <section aria-label="People" className="space-y-4">
      {isAdmin && detail.pendingJoinRequests.length > 0 ? (
        <div className="space-y-3 rounded-2xl border border-border/80 bg-card p-4 shadow-[0_1px_2px_rgb(10_15_44/4%)]">
          <div><h2 className="font-semibold">Join requests</h2><p className="mt-1 text-xs text-muted-foreground">Approve verified people from your configured email domain.</p></div>
          <ul className="divide-y divide-border">
            {detail.pendingJoinRequests.map((request) => (
              <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div><p className="text-sm font-medium">{request.name}</p><p className="text-xs text-muted-foreground">{request.email}</p></div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void run(() => apiFetch(`/api/v1/organizations/${encodeURIComponent(detail.id)}/join-requests/${encodeURIComponent(request.id)}`, { method: "PATCH", json: { approved: false } }).then(() => undefined))}>Reject</Button>
                  <Button type="button" size="sm" disabled={busy} onClick={() => void run(() => apiFetch(`/api/v1/organizations/${encodeURIComponent(detail.id)}/join-requests/${encodeURIComponent(request.id)}`, { method: "PATCH", json: { approved: true } }).then(() => undefined))}>Approve</Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="space-y-3 rounded-2xl border border-border/80 bg-card p-4 shadow-[0_1px_2px_rgb(10_15_44/4%)]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {detail.type === "COMPANY" ? "Employees & staff" : "Students & staff"}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {detail.members.length} total · filter by group, {groupSingular}, or search by name and email.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search name or email..."
                aria-label="Search members"
                className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-8 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger
                type="button"
                aria-label={`Filter by ${groupSingular}`}
                className="inline-flex h-9 min-w-44 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {classFilter !== "ALL" && classFilter !== "UNASSIGNED" ? (
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded text-[10px] font-semibold text-white",
                        classShade(classNameMap.get(classFilter) ?? ""),
                      )}
                    >
                      {initialsFor(classNameMap.get(classFilter) ?? "")}
                    </span>
                  ) : (
                    <Users className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate">
                    {classFilter === "ALL"
                      ? `All ${groupLabel.toLowerCase()}`
                      : classFilter === "UNASSIGNED"
                        ? `No ${groupSingular} assigned`
                        : classNameMap.get(classFilter) ?? `All ${groupLabel.toLowerCase()}`}
                  </span>
                </span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 p-2">
                <div className="mb-2 px-1">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="search"
                      value={classSearch}
                      onChange={(e) => setClassSearch(e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder={`Find a ${groupSingular}...`}
                      className="h-8 w-full rounded-md border border-input bg-background pr-2.5 pl-8 text-xs text-foreground outline-none focus-visible:border-ring"
                    />
                  </div>
                </div>
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Filter by {groupSingular}</DropdownMenuLabel>
                  <DropdownMenuItem
                    className={cn("gap-3 py-2", classFilter === "ALL" && "bg-primary/10")}
                    onClick={() => {
                      setClassFilter("ALL");
                      setPage(1);
                    }}
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted text-muted-foreground">
                      <Users className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">All {groupLabel.toLowerCase()}</span>
                      <span className="block text-[11px] text-muted-foreground">{detail.members.length} total members</span>
                    </span>
                    {classFilter === "ALL" ? <Check className="size-4 text-[#2434E0]" /> : null}
                  </DropdownMenuItem>
                  <div className="max-h-60 space-y-0.5 overflow-y-auto py-0.5">
                    {filteredClasses.map((cls) => {
                      const cover = cls.courses.find((c) => Boolean(c.coverUrl))?.coverUrl ?? null;
                      const selected = classFilter === cls.id;
                      return (
                        <DropdownMenuItem
                          key={cls.id}
                          className={cn("gap-3 py-2", selected && "bg-primary/10")}
                          onClick={() => {
                            setClassFilter(cls.id);
                            setPage(1);
                          }}
                        >
                          {cover ? (
                            <img
                              src={cover}
                              alt=""
                              className="size-8 shrink-0 rounded-lg border border-border object-cover"
                            />
                          ) : (
                            <span
                              className={cn(
                                "grid size-8 shrink-0 place-items-center rounded-lg text-xs font-semibold text-white",
                                classShade(cls.name),
                              )}
                            >
                              {initialsFor(cls.name)}
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{cls.name}</span>
                            <span className="block truncate text-[11px] text-muted-foreground">
                              {cls.teacher.name} · {cls.memberCount} {cls.memberCount === 1 ? "member" : "members"}
                            </span>
                          </span>
                          {selected ? <Check className="size-4 shrink-0 text-[#2434E0]" /> : null}
                        </DropdownMenuItem>
                      );
                    })}
                    {filteredClasses.length === 0 ? (
                      <p className="px-2 py-3 text-center text-xs text-muted-foreground">No matching {groupLabel.toLowerCase()}</p>
                    ) : null}
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className={cn("gap-3 py-2", classFilter === "UNASSIGNED" && "bg-primary/10")}
                    onClick={() => {
                      setClassFilter("UNASSIGNED");
                      setPage(1);
                    }}
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                      —
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">No {groupSingular} assigned</span>
                      <span className="block text-[11px] text-muted-foreground">Unenrolled in any {groupSingular}</span>
                    </span>
                    {classFilter === "UNASSIGNED" ? <Check className="size-4 text-[#2434E0]" /> : null}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setClassFilter("ALL");
                  setPage(1);
                }}
              >
                Reset
              </Button>
            ) : null}
          </div>
        </div>

        <div role="tablist" aria-label="Member groups" className="flex flex-wrap gap-1.5 border-t border-border/60 pt-3">
          {roleTabs.map((tab) => {
            const active = roleFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setRoleFilter(tab.key);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "border-[#2434E0] bg-[#2434E0] text-white"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{tab.label}</span>
                <span className={cn("tabular-nums", active ? "text-white/80" : "text-muted-foreground")}>
                  {roleCounts[tab.key]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}

      {visibleMembers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <p className="text-sm font-medium text-foreground">No members match those filters</p>
          <p className="mt-1 text-xs text-muted-foreground">Try clearing your search or switching the class filter.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-border/70 bg-muted/30 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">{roleFilter === "LEARNER" ? memberLabel : "Member"}</th>
                  <th className="px-3 py-3">{groupLabel}</th>
                  <th className="px-3 py-3">Role</th>
                  <th className="px-3 py-3">Joined</th>
                  <th className="w-16 px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {pagedMembers.map((member) => {
                  const self = member.userId === viewerId;
                  const active = pending?.userId === member.userId ? pending : null;
                  const otherRoles = (["LEARNER", "MENTOR", "ADMIN"] as OrganizationRole[]).filter(
                    (r) => r !== member.role,
                  );
                  const memberClassIds = member.classIds ?? [];
                  const showLearnerLink =
                    canInspectLearners &&
                    member.role === "LEARNER" &&
                    (isAdmin || memberClassIds.some((cid) => openClassIds.has(cid)));
                  const hasMenuActions = showLearnerLink || (isAdmin && !self) || self;
                  const memberClasses = (member.classIds ?? [])
                    .map((cid) => classNameMap.get(cid))
                    .filter((name): name is string => Boolean(name));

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
                              <p className="truncate font-medium text-foreground">
                                {self ? `${member.name} (you)` : member.name}
                              </p>
                              {member.email ? (
                                <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {memberClasses.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {memberClasses.slice(0, 2).map((clsName) => (
                                <span
                                  key={clsName}
                                  className="inline-flex max-w-44 truncate rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-foreground"
                                >
                                  {clsName}
                                </span>
                              ))}
                              {memberClasses.length > 2 ? (
                                <span className="inline-flex rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
                                  +{memberClasses.length - 2}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">Not assigned</span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <Badge variant={member.role === "ADMIN" ? "default" : "secondary"}>
                            {organizationRoleLabel(member.role, detail.type)}
                          </Badge>
                        </td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">
                          <LocalDate iso={member.joinedAt} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {hasMenuActions ? (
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
                                  {showLearnerLink ? (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        router.push(
                                          `/learners/${member.userId}?orgId=${encodeURIComponent(detail.id)}`,
                                        )
                                      }
                                    >
                                      <LineChart className="size-4" />
                                      View progress
                                    </DropdownMenuItem>
                                  ) : null}
                                </DropdownMenuGroup>
                                {isAdmin && !self ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuGroup>
                                      {otherRoles.map((role) => (
                                        <DropdownMenuItem
                                          key={role}
                                          onClick={() =>
                                            setPending({ kind: "role", userId: member.userId, role })
                                          }
                                        >
                                          {role === "ADMIN" ? (
                                            <ShieldCheck className="size-4" />
                                          ) : (
                                            <UserCog className="size-4" />
                                          )}
                                          Make {organizationRoleLabel(role, detail.type)}
                                        </DropdownMenuItem>
                                      ))}
                                    </DropdownMenuGroup>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      variant="destructive"
                                      onClick={() => setPending({ kind: "remove", userId: member.userId })}
                                    >
                                      <Trash2 className="size-4" />
                                      Remove
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                                {self ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      variant="destructive"
                                      onClick={() => setPending({ kind: "leave", userId: member.userId })}
                                    >
                                      <LogOut className="size-4" />
                                      Leave organisation
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : null}
                        </td>
                      </tr>
                      {active ? (
                        <tr>
                          <td colSpan={5} className="bg-destructive/5 px-4 py-3">
                            <div
                              role="alertdialog"
                              aria-label={`Confirm for ${member.name}`}
                              className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <p className="text-sm text-foreground">{confirmText(member, active)}</p>
                              <div className="flex shrink-0 gap-2">
                                <Button
                                  type="button"
                                  variant={active.kind === "role" ? "default" : "destructive"}
                                  size="xs"
                                  loading={busy}
                                  disabled={busy}
                                  onClick={() => void confirmed(member, active)}
                                >
                                  {active.kind === "role"
                                    ? "Yes, change role"
                                    : active.kind === "leave"
                                      ? "Yes, leave"
                                      : "Yes, remove"}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  disabled={busy}
                                  onClick={() => setPending(null)}
                                >
                                  Cancel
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
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <span className="tabular-nums">
                Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, visibleMembers.length)} of{" "}
                {visibleMembers.length}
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
    </section>
  );
}
