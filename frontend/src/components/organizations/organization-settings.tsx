"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api-client";
import { APPROVAL_SENT_MESSAGE, isHeldForApproval, organizationErrorText } from "@/lib/organizations";
import type { OrganizationDetail } from "@/shared/api/organizations";
import type { OrganizationPolicySettings } from "@/shared/api/organizations";
import type { IssuedCredential } from "@/shared/api/admin";
import { CredentialReveal } from "@/components/admin/credential-reveal";

export function OrganizationSettings({ detail }: { detail: OrganizationDetail }) {
  const router = useRouter();
  const [name, setName] = useState(detail.name);
  const [domain, setDomain] = useState(detail.emailDomain ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [credential, setCredential] = useState<IssuedCredential | null>(null);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!name.trim()) return setError("Give the organisation a name.");
    setBusy(true);
    try {
      await apiFetch<OrganizationDetail>(`/api/v1/organizations/${encodeURIComponent(detail.id)}`, { method: "PATCH", json: { name: name.trim() } });
      setMessage("Saved.");
      router.refresh();
    } catch (e) {
      setError(organizationErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const saveDomain = async (event: React.FormEvent) => {
    event.preventDefault(); setError(null); setMessage(null); setBusy(true);
    try {
      const result = await apiFetch<unknown>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/email-domain`, { method: "PATCH", json: { emailDomain: domain.trim() || null } });
      setMessage(isHeldForApproval(result) ? APPROVAL_SENT_MESSAGE : "Email domain updated."); router.refresh();
    } catch (e) { setError(organizationErrorText(e)); }
    finally { setBusy(false); }
  };

  const rotateCredential = async () => {
    if (!window.confirm("Rotate organization API credentials? The current key will stop working immediately.")) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      const result = await apiFetch<IssuedCredential>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/credentials/rotate`, { method: "POST" });
      setCredential(result); setMessage("Credentials rotated. Save the new secret now; it will only be shown once.");
    } catch (e) { setError(organizationErrorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <section aria-label="Settings">
      <form onSubmit={(event) => void save(event)} className="space-y-5 rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)] p-5">
        <div className="space-y-2">
          <Label htmlFor="organization-rename">Organisation name</Label>
          <Input id="organization-rename" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}
        <Button type="submit" loading={busy} disabled={busy}>
          Save name
        </Button>
      </form>
      <form onSubmit={(event) => void saveDomain(event)} className="mt-5 space-y-5 rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)] p-5">
        <div><Label htmlFor="organization-email-domain">Organization email domain</Label><Input id="organization-email-domain" value={domain} onChange={(event) => setDomain(event.target.value)} maxLength={253} placeholder="company.com" /><p className="mt-1 text-sm text-muted-foreground">Used for {detail.policy.effective.joinMode === "DOMAIN_AUTO_JOIN" ? `verified ${detail.type === "COMPANY" ? "employee" : "learner"} auto-join` : detail.policy.effective.joinMode === "APPROVAL_REQUIRED" ? "verified domain join requests that admins approve" : "reference only; membership is invitation-only"}.</p></div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}
        <Button type="submit" variant="outline" loading={busy} disabled={busy}>Save domain</Button>
      </form>
      <OrganizationPolicySettingsPanel detail={detail} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)] p-5">
        <div><h2 className="font-semibold">Integration credentials</h2><p className="mt-1 max-w-xl text-sm text-muted-foreground">Your active API key is shown here. Rotate credentials to replace it; the secret is shown once after rotation.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-xs font-medium text-muted-foreground">Active key</span><code className="rounded bg-muted px-2 py-1 text-xs">{detail.activeApiKey ?? "No active key"}</code></div>
        </div>
        <Button type="button" variant="outline" loading={busy} disabled={busy} onClick={() => void rotateCredential()}>Rotate credentials</Button>
      </div>
      {credential ? <CredentialReveal key={credential.accessKey} accessKey={credential.accessKey} secret={credential.secret} /> : null}
    </section>
  );
}

function OrganizationPolicySettingsPanel({ detail }: { detail: OrganizationDetail }) {
  const router = useRouter();
  const [settings, setSettings] = useState<OrganizationPolicySettings>(detail.policy.settings);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const policy = detail.policy;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(null); setMessage(null);
    try {
      const updated = await apiFetch<OrganizationDetail["policy"]>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/policy`, { method: "PUT", json: settings });
      setSettings(updated.settings);
      setMessage(`Policy version ${updated.version} saved.`);
      router.refresh();
    } catch (e) { setError(organizationErrorText(e)); }
    finally { setBusy(false); }
  }

  const locked = (key: keyof OrganizationPolicySettings) => Object.prototype.hasOwnProperty.call(policy.platformOverrides, key);

  return (
    <form onSubmit={(event) => void save(event)} className="mt-5 space-y-4 rounded-2xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgb(10_15_44/4%)]">
      <div>
        <h2 className="font-semibold">Workspace policies</h2>
        <p className="mt-1 text-sm text-muted-foreground">These settings apply to this organization. Platform overrides take precedence. Version {policy.version}.</p>
      </div>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Membership</span>
        <select disabled={busy || locked("joinMode")} value={locked("joinMode") ? policy.effective.joinMode : settings.joinMode} onChange={(e) => setSettings({ ...settings, joinMode: e.target.value as OrganizationPolicySettings["joinMode"] })} className="flex h-10 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm">
          <option value="DOMAIN_AUTO_JOIN">Verified email domain auto-join</option>
          <option value="APPROVAL_REQUIRED">Verified email domain requires admin approval</option>
          <option value="INVITE_ONLY">Invitation only</option>
        </select>
        {locked("joinMode") ? <span className="block text-xs text-muted-foreground">This setting is controlled by Edorax support.</span> : null}
      </label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy || locked("instructorsCanCreateClasses")} checked={locked("instructorsCanCreateClasses") ? policy.effective.instructorsCanCreateClasses : settings.instructorsCanCreateClasses} onChange={(e) => setSettings({ ...settings, instructorsCanCreateClasses: e.target.checked })} /><span>Allow organization instructors to create classes</span></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy || locked("learnersCanJoinClasses")} checked={locked("learnersCanJoinClasses") ? policy.effective.learnersCanJoinClasses : settings.learnersCanJoinClasses} onChange={(e) => setSettings({ ...settings, learnersCanJoinClasses: e.target.checked })} /><span>Allow learners to join classes using a class code</span></label>
      <label className="block space-y-1 text-sm"><span className="font-medium">When an organization seat pool is full</span><select disabled={busy || locked("fullSeatBehavior")} value={locked("fullSeatBehavior") ? policy.effective.fullSeatBehavior : settings.fullSeatBehavior} onChange={(e) => setSettings({ ...settings, fullSeatBehavior: e.target.value as OrganizationPolicySettings["fullSeatBehavior"] })} className="flex h-10 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"><option value="UNPAID_JOIN">Allow class join without a funded seat</option><option value="REJECT">Reject class join</option></select></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy || locked("reportsEnabled")} checked={locked("reportsEnabled") ? policy.effective.reportsEnabled : settings.reportsEnabled} onChange={(e) => setSettings({ ...settings, reportsEnabled: e.target.checked })} /><span>Enable organization reports and scheduled report emails</span></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy || locked("csvExportsEnabled")} checked={locked("csvExportsEnabled") ? policy.effective.csvExportsEnabled : settings.csvExportsEnabled} onChange={(e) => setSettings({ ...settings, csvExportsEnabled: e.target.checked })} /><span>Allow CSV report exports</span></label>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}
      <Button type="submit" variant="outline" loading={busy} disabled={busy}>Save policies</Button>
    </form>
  );
}
