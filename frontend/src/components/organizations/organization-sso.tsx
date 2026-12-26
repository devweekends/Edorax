"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api-client";

type Role = "ADMIN" | "MENTOR" | "LEARNER";
type Connection = {
  provider: "GOOGLE" | "ENTRA";
  clientId: string;
  tenantId: string | null;
  domain: string;
  domainRecord: string;
  domainVerifiedAt: string | null;
  enabled: boolean;
  defaultRole: Role;
  roleMappings: Record<string, Role>;
  lastSuccessAt: string | null;
  lastError: string | null;
  hasScimToken: boolean;
  required: boolean;
};
type View = { connection: Connection | null; redirectUri: string };

const EMPTY = { provider: "GOOGLE", clientId: "", clientSecret: "", tenantId: "", domain: "", defaultRole: "LEARNER", mappings: "" };

/** "value=ROLE" lines to the API's role mapping object. */
function parseMappings(text: string) {
  return Object.fromEntries(
    text.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
      const at = line.lastIndexOf("=");
      return [line.slice(0, at).trim(), line.slice(at + 1).trim().toUpperCase()];
    }),
  );
}

export function OrganizationSso({ organizationId }: { organizationId: string }) {
  const base = `/api/v1/organizations/${encodeURIComponent(organizationId)}/sso`;
  const [view, setView] = useState<View | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scim, setScim] = useState<{ token: string; baseUrl: string } | null>(null);

  const createScimToken = async () => {
    if (view?.connection?.hasScimToken && !window.confirm("Replace the SCIM token? The old one stops working.")) return;
    setBusy(true);
    setError(null);
    try {
      setScim(await apiFetch<{ token: string; baseUrl: string }>(`${base}/scim-token`, { method: "POST" }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const apply = (next: View) => {
    setView(next);
    const c = next.connection;
    if (c) {
      setForm({
        provider: c.provider, clientId: c.clientId, clientSecret: "", tenantId: c.tenantId ?? "", domain: c.domain, defaultRole: c.defaultRole,
        mappings: Object.entries(c.roleMappings).map(([value, role]) => `${value}=${role}`).join("\n"),
      });
    }
  };

  useEffect(() => {
    apiFetch<View>(base).then(apply).catch((e: Error) => setError(e.message));
  }, [base]);

  const run = async (path: string, method: string, json?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      apply(await apiFetch<View>(`${base}${path}`, { method, json }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    void run("", "PUT", {
      provider: form.provider,
      clientId: form.clientId,
      clientSecret: form.clientSecret || undefined,
      tenantId: form.provider === "ENTRA" ? form.tenantId : undefined,
      domain: form.domain,
      defaultRole: form.defaultRole,
      roleMappings: parseMappings(form.mappings),
    });
  };

  const field = (key: keyof typeof EMPTY, label: string, type = "text", required = true) => (
    <div className="space-y-1">
      <Label htmlFor={`sso-${key}`}>{label}</Label>
      <Input id={`sso-${key}`} type={type} required={required} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} autoComplete="off" />
    </div>
  );
  const select = "block w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
  const connection = view?.connection;

  return (
    <div className="mt-5 space-y-4 rounded-2xl border border-border/80 bg-card p-5">
      <div>
        <h2 className="font-semibold">Single sign-on</h2>
        <p className="mt-1 text-sm text-muted-foreground">Redirect URI for your identity provider: <code className="break-all">{view?.redirectUri ?? "…"}</code></p>
      </div>
      <form onSubmit={save} className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="sso-provider">Identity provider</Label>
          <select id="sso-provider" className={select} value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
            <option value="GOOGLE">Google Workspace</option>
            <option value="ENTRA">Microsoft Entra ID</option>
          </select>
        </div>
        {field("domain", "Company email domain")}
        {form.provider === "ENTRA" ? field("tenantId", "Tenant ID") : null}
        {field("clientId", "Client ID")}
        {field("clientSecret", connection ? "Client secret (leave empty to keep)" : "Client secret", "password", !connection)}
        <div className="space-y-1">
          <Label htmlFor="sso-role">Default role</Label>
          <select id="sso-role" className={select} value={form.defaultRole} onChange={(e) => setForm({ ...form, defaultRole: e.target.value })}>
            <option value="LEARNER">Learner</option>
            <option value="MENTOR">Mentor</option>
          </select>
        </div>
        {form.provider === "ENTRA" ? (
          <div className="space-y-1">
            <Label htmlFor="sso-mappings">Role mappings (one per line: app role or group ID=ADMIN, MENTOR or LEARNER)</Label>
            <textarea id="sso-mappings" rows={3} className={select} value={form.mappings} onChange={(e) => setForm({ ...form, mappings: e.target.value })} />
          </div>
        ) : null}
        <Button type="submit" loading={busy} disabled={busy}>Save</Button>
      </form>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {connection ? (
        <div className="space-y-2 text-sm">
          {connection.domainVerifiedAt ? (
            <p>Domain verified.</p>
          ) : (
            <>
              <p>Add this DNS TXT record on {connection.domain}: <code className="break-all">{connection.domainRecord}</code></p>
              <Button type="button" variant="outline" disabled={busy} onClick={() => void run("/verify-domain", "POST")}>Verify domain</Button>
            </>
          )}
          <p>Status: {connection.enabled ? "On" : "Off"}{connection.lastSuccessAt ? `, last sign-in ${new Date(connection.lastSuccessAt).toLocaleString()}` : ""}</p>
          {connection.lastError ? <p className="text-destructive">Last error: {connection.lastError}</p> : null}
          <Button type="button" variant="outline" disabled={busy || !connection.domainVerifiedAt} onClick={() => void run("/enabled", "PATCH", { enabled: !connection.enabled })}>
            {connection.enabled ? "Turn off SSO" : "Turn on SSO"}
          </Button>
          <div className="space-y-2">
            <p>
              {connection.required
                ? "SSO is mandatory. Password, magic link and Google sign-in are blocked for your domain, except for organization admins and accounts with two-factor codes."
                : "Other sign-in methods still work. Before making SSO mandatory, sign in with it once."}
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={busy || (!connection.required && (!connection.enabled || !connection.lastSuccessAt))}
              onClick={() => {
                if (!connection.required && !window.confirm("Make SSO mandatory? People on your domain will be signed out and must use SSO.")) return;
                void run("/required", "PATCH", { required: !connection.required });
              }}
            >
              {connection.required ? "Make SSO optional" : "Make SSO mandatory"}
            </Button>
          </div>
          {connection.domainVerifiedAt ? (
            <div className="space-y-2 border-t border-border pt-3">
              <p>SCIM provisioning creates and deactivates users from your identity provider.</p>
              <Button type="button" variant="outline" disabled={busy} onClick={() => void createScimToken()}>Create SCIM token</Button>
              {scim ? (
                <p role="status">Copy now, the token is shown once. Tenant URL: <code className="break-all">{scim.baseUrl}</code> Secret token: <code className="break-all">{scim.token}</code></p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
