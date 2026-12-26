"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { APPROVAL_SENT_MESSAGE, countLabel, isHeldForApproval, organizationErrorText, organizationRoleLabel } from "@/lib/organizations";
import { LocalDate } from "@/components/classes/local-date";
import type { OrganizationDetail, OrganizationMemberRow, OrganizationRole } from "@/shared/api/organizations";

type Pending = { kind: "remove" | "role" | "leave"; userId: string; role?: OrganizationRole };

export function OrganizationPeople({ detail, viewerId }: { detail: OrganizationDetail; viewerId: string }) {
  const router = useRouter();
  const isAdmin = detail.viewerRole === "ADMIN";
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<Record<string, OrganizationRole>>({});
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<OrganizationRole | "ALL">("ALL");
  const base = `/api/v1/organizations/${encodeURIComponent(detail.id)}/members`;
  const visibleMembers = useMemo(() => detail.members.filter((member) => {
    const needle = search.trim().toLowerCase();
    const matchesSearch = !needle || member.name.toLowerCase().includes(needle) || member.email?.toLowerCase().includes(needle);
    return matchesSearch && (roleFilter === "ALL" || member.role === roleFilter);
  }), [detail.members, search, roleFilter]);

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
    if (item.kind === "leave") return "Leave this organisation? You will lose access to its classes. An admin can invite you again.";
    if (item.kind === "role") {
      return `Change ${member.name}'s role to ${organizationRoleLabel(item.role ?? member.role, detail.type)}?`;
    }
    return `Remove ${member.name} from this organisation? Their classes stay in the organisation and you can still open them.`;
  };

  const confirmed = (member: OrganizationMemberRow, item: Pending) => {
    const url = `${base}/${encodeURIComponent(member.userId)}`;
    const report = (data: unknown) => {
      if (!isHeldForApproval(data)) return;
      setNotice(APPROVAL_SENT_MESSAGE);
      setSelectedRoles({});
    };
    if (item.kind === "role") return run(() => apiFetch<unknown>(url, { method: "PATCH", json: { role: item.role } }).then(report));
    if (item.kind === "leave") return run(() => apiFetch<void>(url, { method: "DELETE" }), () => router.push("/organizations"));
    return run(() => apiFetch<unknown>(url, { method: "DELETE" }).then(report));
  };

  return (
    <section aria-label="People" className="space-y-3">
      <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)] p-4 sm:flex-row sm:items-end sm:justify-between">
        <div><h2 className="font-semibold">{detail.type === "COMPANY" ? "Employees and instructors" : "Organization members"}</h2><p className="mt-1 text-sm text-muted-foreground">{detail.members.length} total · find people and manage their roles.</p></div>
        <div className="grid gap-2 sm:grid-cols-[minmax(14rem,1fr)_10rem]">
          <label className="space-y-1 text-xs font-medium text-muted-foreground">Search members<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or email" className="mt-1 h-10 w-full rounded-md border border-input bg-background shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 px-3 text-sm text-foreground" /></label>
          <label className="space-y-1 text-xs font-medium text-muted-foreground">Role<select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as OrganizationRole | "ALL")} className="mt-1 h-10 w-full rounded-md border border-input bg-background shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 px-3 text-sm text-foreground"><option value="ALL">All roles</option>{(["ADMIN", "MENTOR", "LEARNER"] as OrganizationRole[]).map((role) => <option key={role} value={role}>{organizationRoleLabel(role, detail.type)}</option>)}</select></label>
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {notice ? <p role="status" className="text-sm text-muted-foreground">{notice}</p> : null}
      <ul className="space-y-3">
        {visibleMembers.map((member) => {
          const self = member.userId === viewerId;
          const active = pending?.userId === member.userId ? pending : null;
          return (
            <li key={member.userId} className="rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 break-words font-semibold">{self ? `${member.name} (you)` : member.name}</p>
                    <Badge variant={member.role === "ADMIN" ? "default" : "secondary"}>{organizationRoleLabel(member.role, detail.type)}</Badge>
                  </div>
                  {member.email ? <p className="truncate text-sm text-muted-foreground">{member.email}</p> : null}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {countLabel(member.classCount, detail.type === "COMPANY" ? "team" : "class", detail.type === "COMPANY" ? "teams" : "classes")} · Joined <LocalDate iso={member.joinedAt} />
                  </p>
                </div>
                {active ? null : (
                  <div className="flex flex-wrap gap-2">
                    {isAdmin && !self ? (
                      <>
                        <select aria-label={`Role for ${member.name}`} value={selectedRoles[member.userId] ?? member.role} onChange={(event) => setSelectedRoles((current) => ({ ...current, [member.userId]: event.target.value as OrganizationRole }))} className="h-8 rounded-md border border-input bg-background shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 px-2 text-xs">
                          {(["ADMIN", "MENTOR", "LEARNER"] as OrganizationRole[]).map((role) => <option key={role} value={role}>{organizationRoleLabel(role, detail.type)}</option>)}
                        </select>
                        <Button type="button" variant="outline" size="xs" disabled={(selectedRoles[member.userId] ?? member.role) === member.role} onClick={() => setPending({ kind: "role", userId: member.userId, role: selectedRoles[member.userId] ?? member.role })}>
                          Change role
                        </Button>
                        <Button type="button" variant="outline" size="xs" onClick={() => setPending({ kind: "remove", userId: member.userId })}>
                          Remove
                        </Button>
                      </>
                    ) : null}
                    {self ? (
                      <Button type="button" variant="outline" size="xs" onClick={() => setPending({ kind: "leave", userId: member.userId })}>
                        Leave organisation
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>
              {active ? (
                <div role="alertdialog" aria-label={`Confirm for ${member.name}`}className="mt-3 flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm">{confirmText(member, active)}</p>
                  <div className="flex shrink-0 gap-2">
                    <Button type="button" variant={active.kind === "role" ? "default" : "destructive"} size="xs" loading={busy} disabled={busy} onClick={() => void confirmed(member, active)}>
                      {active.kind === "role" ? "Yes, change role" : active.kind === "leave" ? "Yes, leave" : "Yes, remove"}
                    </Button>
                    <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => setPending(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {!visibleMembers.length ? <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">No members match those filters.</div> : null}
    </section>
  );
}
