"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LocalDate } from "@/components/classes/local-date";
import { apiFetch } from "@/lib/api-client";
import { organizationErrorText } from "@/lib/organizations";
import {
  CONFIGURABLE_APPROVAL_ACTIONS,
  type ApprovalRequestRow,
  type ApprovalStatusName,
  type ApprovalWorkflowRow,
  type ConfigurableApprovalAction,
  type SaveApprovalWorkflowResult,
} from "@/shared/api/approvals";
import type { OrganizationDetail } from "@/shared/api/organizations";

const ACTION_LABEL: Record<ConfigurableApprovalAction, string> = {
  MEMBER_ROLE_CHANGE: "Change a member’s role",
  MEMBER_REMOVE: "Remove a member",
  ADMIN_INVITE: "Invite an admin",
  EMAIL_DOMAIN_CHANGE: "Change the email domain",
};

const STATUS_LABEL: Record<ApprovalStatusName, string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  EXECUTING: "Applying",
  EXECUTED: "Applied",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
  CANCELLED: "Withdrawn",
  FAILED: "Failed",
};

const FILTERS: Array<{ label: string; statuses: ApprovalStatusName[] | null }> = [
  { label: "Pending", statuses: ["PENDING"] },
  { label: "Approved", statuses: ["APPROVED", "EXECUTING", "EXECUTED", "FAILED"] },
  { label: "Rejected", statuses: ["REJECTED"] },
  { label: "Expired", statuses: ["EXPIRED"] },
  { label: "All", statuses: null },
];

const CARD = "rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)] p-5";
const FIELD = "h-10 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

type Admin = { userId: string; name: string };

export function OrganizationApprovals({ detail, viewerId }: { detail: OrganizationDetail; viewerId: string }) {
  const router = useRouter();
  const base = `/api/v1/organizations/${encodeURIComponent(detail.id)}`;
  const [requests, setRequests] = useState<ApprovalRequestRow[] | null>(null);
  const [workflows, setWorkflows] = useState<ApprovalWorkflowRow[] | null>(null);
  const [filter, setFilter] = useState("Pending");
  const [comments, setComments] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const admins = detail.members.filter((member) => member.role === "ADMIN");
  const nameOf = (userId: string) => detail.members.find((member) => member.userId === userId)?.name ?? "Former member";

  const load = useCallback(async () => {
    try {
      const [requestRows, workflowRows] = await Promise.all([
        apiFetch<ApprovalRequestRow[]>(`${base}/approvals`),
        apiFetch<ApprovalWorkflowRow[]>(`${base}/approval-workflows`),
      ]);
      setRequests(requestRows);
      setWorkflows(workflowRows);
    } catch (e) {
      setError(organizationErrorText(e));
    }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the requests resolve
    void load();
  }, [load]);

  const run = async (key: string, work: () => Promise<string>) => {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      setMessage(await work());
    } catch (e) {
      setError(organizationErrorText(e));
    } finally {
      await load();
      router.refresh();
      setBusy(null);
    }
  };

  const decide = (request: ApprovalRequestRow, verdict: "APPROVE" | "REJECT") =>
    run(request.id, async () => {
      const row = await apiFetch<ApprovalRequestRow>(`${base}/approvals/${encodeURIComponent(request.id)}/decision`, {
        method: "POST",
        json: { verdict, comment: comments[request.id]?.trim() || undefined },
      });
      if (row.status === "FAILED") return `Approved, but the change could not be applied. ${row.failureReason ?? ""}`;
      if (row.status === "EXECUTED") return "Approved and applied.";
      if (row.status === "REJECTED") return "Request rejected.";
      return "Approval recorded. Waiting for more approvals.";
    });

  const withdraw = (request: ApprovalRequestRow) =>
    run(request.id, async () => {
      await apiFetch<ApprovalRequestRow>(`${base}/approvals/${encodeURIComponent(request.id)}/cancel`, { method: "POST" });
      return "Request withdrawn.";
    });

  const save = (workflow: ApprovalWorkflowRow) =>
    run(workflow.action, async () => {
      const { action, ...settings } = workflow;
      const result = await apiFetch<SaveApprovalWorkflowResult>(`${base}/approval-workflows/${action}`, { method: "PUT", json: settings });
      return result.request ? "This change needs approval. It was sent to the approvers." : "Workflow saved.";
    });

  const statuses = FILTERS.find((item) => item.label === filter)?.statuses;
  const visible = (requests ?? []).filter((request) => !statuses || statuses.includes(request.status));

  return (
    <section aria-label="Approvals" className="space-y-7">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">Approvals</h2>
        <p className="mt-1 text-sm text-muted-foreground">Review sensitive changes before they are applied.</p>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter requests">
          {FILTERS.map((item) => (
            <Button key={item.label} type="button" size="xs" variant={filter === item.label ? "default" : "outline"} aria-pressed={filter === item.label} onClick={() => setFilter(item.label)}>
              {item.label}
            </Button>
          ))}
        </div>
        {requests === null ? <p className="text-sm text-muted-foreground">{error ? "Requests could not be loaded." : "Loading requests…"}</p> : null}
        {requests !== null && !visible.length ? <p className={`${CARD} text-center text-sm text-muted-foreground`}>No requests here.</p> : null}
        <ul className="space-y-3">
          {visible.map((request) => (
            <li key={request.id} className={`${CARD} space-y-3`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 break-words font-semibold">{request.summary}</p>
                <Badge variant={request.status === "PENDING" ? "default" : "secondary"}>{STATUS_LABEL[request.status]}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Requested by {nameOf(request.requestedById)} on <LocalDate iso={request.createdAt} />. Needs {request.requiredApprovals} approval{request.requiredApprovals === 1 ? "" : "s"}.
                {request.status === "PENDING" ? <> Expires <LocalDate iso={request.expiresAt} />.</> : null}
              </p>
              {request.decisions.length ? (
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {request.decisions.map((decision) => (
                    <li key={decision.approverId}>
                      {nameOf(decision.approverId)} {decision.verdict === "APPROVE" ? "approved" : "rejected"}
                      {decision.comment ? `: ${decision.comment}` : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
              {request.failureReason ? <p className="text-sm text-destructive">{request.failureReason}</p> : null}
              {request.canDecide ? (
                <div className="flex flex-wrap gap-2">
                  <Input className="min-w-52 flex-1" aria-label={`Comment on: ${request.summary}`} placeholder="Comment (optional)" maxLength={500} value={comments[request.id] ?? ""} onChange={(event) => setComments((current) => ({ ...current, [request.id]: event.target.value }))} />
                  <Button type="button" loading={busy === request.id} disabled={busy !== null} onClick={() => void decide(request, "APPROVE")}>Approve</Button>
                  <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void decide(request, "REJECT")}>Reject</Button>
                </div>
              ) : null}
              {request.status === "PENDING" && request.requestedById === viewerId ? (
                <Button type="button" variant="outline" size="xs" disabled={busy !== null} onClick={() => void withdraw(request)}>Withdraw request</Button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-3">
        <h3 className="text-base font-semibold tracking-tight text-foreground">Approval workflows</h3>
        {workflows === null
          ? null
          : CONFIGURABLE_APPROVAL_ACTIONS.map((action) => {
              const saved = workflows.find((item) => item.action === action);
              return (
                <WorkflowForm
                  // Remount when the saved settings change, so the form shows what is really in force.
                  key={`${action}:${JSON.stringify(saved)}`}
                  initial={saved ?? { action, enabled: false, requiredApprovals: 1, approverIds: [], expiresInHours: 72 }}
                  admins={admins}
                  busy={busy === action}
                  disabled={busy !== null}
                  onSave={(workflow) => void save(workflow)}
                />
              );
            })}
      </div>
    </section>
  );
}

function WorkflowForm({ initial, admins, busy, disabled, onSave }: { initial: ApprovalWorkflowRow; admins: Admin[]; busy: boolean; disabled: boolean; onSave: (workflow: ApprovalWorkflowRow) => void }) {
  const [draft, setDraft] = useState(() => ({ ...initial, approverIds: initial.approverIds.filter((id) => admins.some((admin) => admin.userId === id)) }));
  const toggle = (userId: string) =>
    setDraft((current) => ({
      ...current,
      approverIds: current.approverIds.includes(userId) ? current.approverIds.filter((id) => id !== userId) : [...current.approverIds, userId],
    }));
  const valid = draft.requiredApprovals >= 1 && draft.approverIds.length >= draft.requiredApprovals && draft.expiresInHours >= 1 && draft.expiresInHours <= 720;

  return (
    <form
      className={`${CARD} space-y-4`}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
    >
      <label className="flex items-center gap-2 font-semibold">
        <input type="checkbox" className="size-4" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} />
        {ACTION_LABEL[draft.action]}
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Approvers</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {admins.map((admin) => (
            <label key={admin.userId} className="inline-flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={draft.approverIds.includes(admin.userId)} onChange={() => toggle(admin.userId)} />
              {admin.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Approvals needed
          <input type="number" min={1} max={10} className={`${FIELD} w-32`} value={draft.requiredApprovals} onChange={(event) => setDraft({ ...draft, requiredApprovals: Number(event.target.value) })} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Expires after (hours)
          <input type="number" min={1} max={720} className={`${FIELD} w-40`} value={draft.expiresInHours} onChange={(event) => setDraft({ ...draft, expiresInHours: Number(event.target.value) })} />
        </label>
      </div>
      {valid ? null : <p className="text-sm text-muted-foreground">Pick at least as many approvers as approvals needed.</p>}
      <Button type="submit" variant="outline" loading={busy} disabled={disabled || !valid}>Save workflow</Button>
    </form>
  );
}
