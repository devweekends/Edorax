"use client";

import { Fragment, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Link2, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiFetch } from "@/lib/api-client";
import { copyToClipboard } from "@/lib/clipboard";
import { APPROVAL_SENT_MESSAGE, isHeldForApproval, organizationErrorText, organizationRoleLabel } from "@/lib/organizations";
import { LocalDate } from "@/components/classes/local-date";
import type { OrganizationDetail, OrganizationInviteRow, OrganizationRole } from "@/shared/api/organizations";
import type { ApprovalPendingResult } from "@/shared/api/approvals";

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function extractEmails(raw: string): string[] {
  const matches = raw.match(EMAIL_RE) ?? [];
  return [...new Set(matches.map((e) => e.toLowerCase()))].slice(0, 500);
}

function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const ok = await copyToClipboard(url);
    setCopied(ok);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Button type="button" variant="ghost" size="xs" onClick={() => void copy()}>
      {copied ? <Check className="size-3.5" /> : <Link2 className="size-3.5" />}
      {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

export function OrganizationInvites({ detail }: { detail: OrganizationDetail }) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [emailsInput, setEmailsInput] = useState("");
  const [role, setRole] = useState<OrganizationRole>("LEARNER");
  const [busy, setBusy] = useState<"send" | "csv" | "link" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);

  const base = `/api/v1/organizations/${encodeURIComponent(detail.id)}/invites`;
  const learnerLabel = organizationRoleLabel("LEARNER", detail.type);
  const mentorLabel = organizationRoleLabel("MENTOR", detail.type);
  const adminLabel = organizationRoleLabel("ADMIN", detail.type);

  const sendInvites = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const parsed = extractEmails(emailsInput);
    if (parsed.length === 0) {
      setError("Enter at least one valid email address.");
      return;
    }

    setBusy("send");
    try {
      let held = 0;
      if (parsed.length === 1 || role === "ADMIN") {
        for (const addr of parsed) {
          const row = await apiFetch<OrganizationInviteRow | ApprovalPendingResult>(base, {
            method: "POST",
            json: { role, email: addr },
          });
          if (isHeldForApproval(row)) held += 1;
        }
      } else {
        await apiFetch<OrganizationInviteRow[]>(`${base}/bulk`, {
          method: "POST",
          json: { role, emails: parsed },
        });
      }
      setEmailsInput("");
      setNotice(held > 0 ? APPROVAL_SENT_MESSAGE : `Sent ${parsed.length} ${parsed.length === 1 ? "invite" : "invites"}.`);
      router.refresh();
    } catch (err) {
      setError(organizationErrorText(err));
    } finally {
      setBusy(null);
    }
  };

  const handleCsvFile = async (file: File) => {
    setError(null);
    setNotice(null);
    const text = await file.text();
    const parsed = extractEmails(text);
    if (parsed.length === 0) {
      setError("No valid email addresses found in that file.");
      return;
    }

    const bulkRole: "LEARNER" | "MENTOR" = role === "MENTOR" ? "MENTOR" : "LEARNER";
    setBusy("csv");
    try {
      const rows = await apiFetch<OrganizationInviteRow[]>(`${base}/bulk`, {
        method: "POST",
        json: { role: bulkRole, emails: parsed },
      });
      setNotice(`Imported ${rows.length} ${rows.length === 1 ? "invite" : "invites"} from ${file.name}.`);
      router.refresh();
    } catch (err) {
      setError(organizationErrorText(err));
    } finally {
      setBusy(null);
    }
  };

  const copyNewLink = async () => {
    setError(null);
    setNotice(null);
    setBusy("link");
    try {
      const row = await apiFetch<OrganizationInviteRow | ApprovalPendingResult>(base, {
        method: "POST",
        json: { role, email: null },
      });
      if (isHeldForApproval(row)) {
        setNotice(APPROVAL_SENT_MESSAGE);
      } else {
        await copyToClipboard(row.url);
        setNotice("One-time invite link created and copied.");
      }
      router.refresh();
    } catch (err) {
      setError(organizationErrorText(err));
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (invite: OrganizationInviteRow) => {
    setCancelling(invite.id);
    setError(null);
    try {
      await apiFetch<void>(`${base}/${encodeURIComponent(invite.id)}`, { method: "DELETE" });
      setConfirming(null);
      router.refresh();
    } catch (err) {
      setError(organizationErrorText(err));
    } finally {
      setCancelling(null);
    }
  };

  return (
    <section aria-label="Invites" className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">Invite people</h2>
            <p className="text-xs text-muted-foreground">
              Enter one or more emails, upload a CSV, or copy a one-time link.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleCsvFile(f);
                e.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={busy === "csv"}
              disabled={busy !== null}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-3.5" />
              Upload CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={busy === "link"}
              disabled={busy !== null}
              onClick={() => void copyNewLink()}
            >
              <Link2 className="size-3.5" />
              Copy invite link
            </Button>
          </div>
        </div>

        <form onSubmit={(e) => void sendInvites(e)} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            type="text"
            value={emailsInput}
            onChange={(e) => setEmailsInput(e.target.value)}
            placeholder="name@example.com, person2@example.com"
            aria-label="Email addresses"
            className="h-9 flex-1"
          />
          <select
            aria-label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value as OrganizationRole)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none"
          >
            <option value="LEARNER">{learnerLabel}</option>
            <option value="MENTOR">{mentorLabel}</option>
            <option value="ADMIN">{adminLabel}</option>
          </select>
          <Button type="submit" size="sm" loading={busy === "send"} disabled={busy !== null || !emailsInput.trim()}>
            Send invite
          </Button>
        </form>

        {error ? (
          <p role="alert" className="mt-3 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="mt-3 text-xs font-medium text-[#2434E0]">
            {notice}
          </p>
        ) : null}
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-foreground">Pending invites</h3>
          <Badge variant="secondary">{detail.invites.length}</Badge>
        </div>

        {detail.invites.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-card px-4 py-6 text-center text-xs text-muted-foreground">
            No pending invites.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border/70 bg-muted/30 text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Recipient</th>
                  <th className="px-3 py-2.5">Role</th>
                  <th className="px-3 py-2.5">Expires</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {detail.invites.map((invite) => (
                  <Fragment key={invite.id}>
                    <tr className="hover:bg-muted/20">
                      <td className="px-4 py-2.5 font-medium text-foreground">
                        {invite.email ?? "One-time invite link"}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge variant="secondary">{organizationRoleLabel(invite.role, detail.type)}</Badge>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">
                        <LocalDate iso={invite.expiresAt} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <CopyLinkButton url={invite.url} />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Revoke invite"
                            onClick={() => setConfirming(invite.id)}
                          >
                            <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                    {confirming === invite.id ? (
                      <tr>
                        <td colSpan={4} className="bg-destructive/5 px-4 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span>Revoke this invite?</span>
                            <div className="flex gap-2">
                              <Button
                                type="button"
                                variant="destructive"
                                size="xs"
                                loading={cancelling === invite.id}
                                disabled={cancelling !== null}
                                onClick={() => void revoke(invite)}
                              >
                                Revoke
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled={cancelling !== null}
                                onClick={() => setConfirming(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
