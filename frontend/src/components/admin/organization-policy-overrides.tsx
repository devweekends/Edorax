"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { OrganizationPolicySettings, OrganizationPolicyView } from "@/shared/api/organizations";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

const keys: Array<keyof OrganizationPolicySettings> = [
  "joinMode", "instructorsCanCreateClasses", "learnersCanJoinClasses", "fullSeatBehavior", "reportsEnabled", "csvExportsEnabled",
];

export function OrganizationPolicyOverrides({ organizationId, initial }: { organizationId: string; initial: OrganizationPolicyView }) {
  const router = useRouter();
  const [overrides, setOverrides] = useState<Partial<OrganizationPolicySettings>>(initial.platformOverrides);
  const [enabled, setEnabled] = useState<Set<keyof OrganizationPolicySettings>>(new Set(Object.keys(initial.platformOverrides) as Array<keyof OrganizationPolicySettings>));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function setActive(key: keyof OrganizationPolicySettings, active: boolean) {
    setEnabled((current) => {
      const next = new Set(current);
      if (active) next.add(key); else next.delete(key);
      return next;
    });
  }

  async function save() {
    setBusy(true); setError(null); setMessage(null);
    const next = Object.fromEntries(keys.filter((key) => enabled.has(key)).map((key) => [key, overrides[key] ?? initial.settings[key]])) as Partial<OrganizationPolicySettings>;
    try {
      const result = await apiFetch<OrganizationPolicyView>(`/api/v1/admin/organizations/${encodeURIComponent(organizationId)}/policy-overrides`, { method: "PUT", json: { overrides: next } });
      setOverrides(result.platformOverrides);
      setEnabled(new Set(Object.keys(result.platformOverrides) as Array<keyof OrganizationPolicySettings>));
      setMessage(`Platform overrides saved. Policy version ${result.version}.`);
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save policy overrides."); }
    finally { setBusy(false); }
  }

  const booleanOverride = (key: "instructorsCanCreateClasses" | "learnersCanJoinClasses" | "reportsEnabled" | "csvExportsEnabled", label: string) => (
    <div className="flex flex-wrap items-center gap-3 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={enabled.has(key)} onChange={(event) => setActive(key, event.target.checked)} />Force {label}</label><select disabled={!enabled.has(key)} value={String(overrides[key] ?? initial.settings[key])} onChange={(event) => setOverrides({ ...overrides, [key]: event.target.value === "true" })} className="h-9 rounded-md border border-input bg-background px-2"><option value="true">Enabled</option><option value="false">Disabled</option></select></div>
  );

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div><h2 className="font-semibold">Platform policy overrides</h2><p className="mt-1 text-sm text-muted-foreground">Enabled values take precedence over this organization’s settings. Turn an option off to let its organization admin control it.</p></div>
      <label className="flex flex-wrap items-center gap-3 text-sm"><input type="checkbox" checked={enabled.has("joinMode")} onChange={(event) => setActive("joinMode", event.target.checked)} />Force membership mode<select disabled={!enabled.has("joinMode")} value={overrides.joinMode ?? initial.settings.joinMode} onChange={(event) => setOverrides({ ...overrides, joinMode: event.target.value as OrganizationPolicySettings["joinMode"] })} className="h-9 rounded-md border border-input bg-background px-2"><option value="INVITE_ONLY">Invitation only</option><option value="APPROVAL_REQUIRED">Domain join requires approval</option><option value="DOMAIN_AUTO_JOIN">Verified domain auto-join</option></select></label>
      {booleanOverride("instructorsCanCreateClasses", "instructor class creation")}
      {booleanOverride("learnersCanJoinClasses", "learner class joining")}
      <label className="flex flex-wrap items-center gap-3 text-sm"><input type="checkbox" checked={enabled.has("fullSeatBehavior")} onChange={(event) => setActive("fullSeatBehavior", event.target.checked)} />Force full-seat behavior<select disabled={!enabled.has("fullSeatBehavior")} value={overrides.fullSeatBehavior ?? initial.settings.fullSeatBehavior} onChange={(event) => setOverrides({ ...overrides, fullSeatBehavior: event.target.value as OrganizationPolicySettings["fullSeatBehavior"] })} className="h-9 rounded-md border border-input bg-background px-2"><option value="REJECT">Reject class join</option><option value="UNPAID_JOIN">Allow unfunded class join</option></select></label>
      {booleanOverride("reportsEnabled", "reports")}
      {booleanOverride("csvExportsEnabled", "CSV export")}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}{message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}
      <Button type="button" variant="outline" loading={busy} disabled={busy} onClick={() => void save()}>Save platform overrides</Button>
    </section>
  );
}
