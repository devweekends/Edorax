"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api-client";
import { organizationErrorText } from "@/lib/organizations";
import type { OrganizationDetail } from "@/shared/api/organizations";
import type { IssuedCredential } from "@/shared/api/admin";
import { CredentialReveal } from "@/components/admin/credential-reveal";
import { OrganizationSso } from "@/components/organizations/organization-sso";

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
      await apiFetch<OrganizationDetail>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/email-domain`, { method: "PATCH", json: { emailDomain: domain.trim() || null } });
      setMessage("Email domain updated."); router.refresh();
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
        <div><Label htmlFor="organization-email-domain">Email domain auto-join</Label><Input id="organization-email-domain" value={domain} onChange={(event) => setDomain(event.target.value)} maxLength={253} placeholder="company.com" /><p className="mt-1 text-sm text-muted-foreground">People with a verified email on this domain join as {detail.type === "COMPANY" ? "employees" : "learners"} when they open the organization workspace. It works only after you verify the same domain under Single sign-on.</p></div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}
        <Button type="submit" variant="outline" loading={busy} disabled={busy}>Save domain</Button>
      </form>
      <OrganizationSso organizationId={detail.id} />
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
