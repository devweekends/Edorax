import type { ApprovalDecision, ApprovalRequest, Prisma } from "../../generated/prisma/index.js";
import type {
  ApprovalRequestRow,
  ApprovalWorkflowRow,
  ConfigurableApprovalAction,
  SaveApprovalWorkflowResult,
} from "../../shared/api/approvals.js";
import type { OrganizationRole } from "../../shared/api/organizations.js";
import { prisma } from "../../db/prisma.js";
import type { SessionUser } from "../../types/auth.js";
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError, isAppError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { dispatchNotification } from "../notifications/service.js";
import {
  changeMemberRole,
  createInvite,
  removeMember,
  requireOrganizationAdmin,
  setOrganizationEmailDomain,
} from "../organizations/members.js";
import { notifyApprovalDecided, notifyApprovalRequested } from "./notifications.js";

// Multi-step approvals for organisation admin actions. Rules that hold everywhere:
//  - only current organisation admins can approve, and only they can read requests;
//  - nobody approves their own request, or a request that targets them;
//  - an approved request runs once, with the requester's permissions, re-checked at that moment;
//  - changing a workflow that is on needs approval too, so one admin cannot switch it off and act.

const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_EXPIRY_HOURS = 72;
const STUCK_EXECUTION_MS = 10 * 60 * 1000;

export type GatedOperation =
  | { action: "MEMBER_ROLE_CHANGE"; userId: string; role: OrganizationRole }
  | { action: "MEMBER_REMOVE"; userId: string }
  | { action: "ADMIN_INVITE"; email: string | null }
  | { action: "EMAIL_DOMAIN_CHANGE"; emailDomain: string | null };

type WorkflowSettings = Omit<ApprovalWorkflowRow, "action">;

type StoredOperation =
  | Exclude<GatedOperation, { action: "MEMBER_ROLE_CHANGE" }>
  | { action: "MEMBER_ROLE_CHANGE"; userId: string; role: OrganizationRole; fromRole: OrganizationRole }
  | { action: "WORKFLOW_CHANGE"; target: ConfigurableApprovalAction; settings: WorkflowSettings };

type RequestWithDecisions = ApprovalRequest & { decisions: ApprovalDecision[] };

// --- Helpers ----------------------------------------------------------------------------------

async function adminIds(organizationId: string, db: Prisma.TransactionClient = prisma): Promise<string[]> {
  const rows = await db.organizationMember.findMany({ where: { organizationId, role: "ADMIN" }, select: { userId: true } });
  return rows.map((row) => row.userId);
}

function targetUserId(operation: StoredOperation): string | null {
  return "userId" in operation ? operation.userId : null;
}

/** Who may still decide: assigned, still an admin, and neither the requester nor the target. */
function eligibleApprovers(assigned: string[], admins: string[], requesterId: string, targetId: string | null): string[] {
  return [...new Set(assigned)].filter((id) => admins.includes(id) && id !== requesterId && id !== targetId);
}

function openKeyFor(operation: StoredOperation): string {
  switch (operation.action) {
    case "MEMBER_ROLE_CHANGE":
    case "MEMBER_REMOVE":
      return `${operation.action}:${operation.userId}`;
    case "ADMIN_INVITE":
      return `${operation.action}:${operation.email?.toLowerCase() ?? "open-link"}`;
    case "EMAIL_DOMAIN_CHANGE":
      return operation.action;
    case "WORKFLOW_CHANGE":
      return `${operation.action}:${operation.target}`;
  }
}

async function memberLabel(organizationId: string, userId: string): Promise<{ label: string; role: OrganizationRole }> {
  const member = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true, user: { select: { name: true, email: true } } },
  });
  if (!member) throw new NotFoundError("That person is not in this organisation.");
  return { label: member.user.name ?? member.user.email, role: member.role };
}

function toRow(request: RequestWithDecisions, viewerId: string, admins: string[]): ApprovalRequestRow {
  const operation = request.payload as unknown as StoredOperation;
  const canDecide =
    request.status === "PENDING" &&
    request.expiresAt > new Date() &&
    eligibleApprovers(request.approverIds, admins, request.requestedById, targetUserId(operation)).includes(viewerId) &&
    !request.decisions.some((decision) => decision.approverId === viewerId);

  return {
    id: request.id,
    action: request.action,
    summary: request.summary,
    status: request.status,
    requestedById: request.requestedById,
    requiredApprovals: request.requiredApprovals,
    approverIds: request.approverIds,
    decisions: request.decisions.map((decision) => ({
      approverId: decision.approverId,
      verdict: decision.verdict,
      comment: decision.comment,
      createdAt: decision.createdAt.toISOString(),
    })),
    canDecide,
    expiresAt: request.expiresAt.toISOString(),
    createdAt: request.createdAt.toISOString(),
    resolvedAt: request.resolvedAt?.toISOString() ?? null,
    executedAt: request.executedAt?.toISOString() ?? null,
    failureReason: request.failureReason,
  };
}

async function loadRow(requestId: string, viewerId: string): Promise<ApprovalRequestRow> {
  const request = await prisma.approvalRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { decisions: { orderBy: { createdAt: "asc" } } },
  });
  return toRow(request, viewerId, await adminIds(request.organizationId));
}

// --- Submitting -------------------------------------------------------------------------------

async function createRequest(input: {
  user: SessionUser;
  organizationId: string;
  operation: StoredOperation;
  summary: string;
  approverIds: string[];
  requiredApprovals: number;
  expiresInHours: number;
}): Promise<ApprovalRequestRow> {
  const { user, organizationId, operation } = input;
  // An expired request must not keep blocking a new one for the same change.
  await expireApprovalRequests(new Date(), organizationId);

  let request: ApprovalRequest;
  try {
    request = await prisma.$transaction(async (tx) => {
      const row = await tx.approvalRequest.create({
        data: {
          organizationId,
          action: operation.action,
          requestedById: user.id,
          payload: operation as unknown as Prisma.InputJsonValue,
          summary: input.summary,
          requiredApprovals: input.requiredApprovals,
          approverIds: input.approverIds,
          openKey: openKeyFor(operation),
          expiresAt: new Date(Date.now() + input.expiresInHours * HOUR_MS),
        },
      });
      await tx.organizationAuditEvent.create({
        data: { organizationId, actorId: user.id, action: "approval.requested", summary: `Approval requested: ${input.summary}`, metadata: { requestId: row.id } },
      });
      return row;
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new ConflictError("An approval request for this change is already open.", "APPROVAL_ALREADY_PENDING");
    throw error;
  }

  await dispatchNotification(() => notifyApprovalRequested(request.id));
  return loadRow(request.id, user.id);
}

/**
 * Call before applying a sensitive action. Returns null when no workflow covers it (the caller
 * applies it as before), or the open request when it must wait for approval.
 */
export async function holdForApproval(user: SessionUser, organizationId: string, operation: GatedOperation): Promise<ApprovalRequestRow | null> {
  await requireOrganizationAdmin(user, organizationId);
  const workflow = await prisma.approvalWorkflow.findUnique({
    where: { organizationId_action: { organizationId, action: operation.action } },
  });
  if (!workflow?.enabled) return null;

  let stored: StoredOperation;
  let summary: string;
  switch (operation.action) {
    case "MEMBER_ROLE_CHANGE": {
      const member = await memberLabel(organizationId, operation.userId);
      stored = { ...operation, fromRole: member.role };
      summary = `Change ${member.label}'s role from ${member.role} to ${operation.role}`;
      break;
    }
    case "MEMBER_REMOVE": {
      const member = await memberLabel(organizationId, operation.userId);
      stored = operation;
      summary = `Remove ${member.label} from the organization`;
      break;
    }
    case "ADMIN_INVITE":
      stored = operation;
      summary = operation.email ? `Invite ${operation.email} as an admin` : "Create an open admin invite link";
      break;
    case "EMAIL_DOMAIN_CHANGE":
      stored = operation;
      summary = operation.emailDomain ? `Set the email domain to ${operation.emailDomain}` : "Remove the email domain";
      break;
  }

  const eligible = eligibleApprovers(workflow.approverIds, await adminIds(organizationId), user.id, targetUserId(stored));
  if (eligible.length < workflow.requiredApprovals) {
    throw new UnprocessableError("There are not enough available approvers for this action. Update the approval workflow.", "APPROVERS_UNAVAILABLE");
  }

  return createRequest({
    user,
    organizationId,
    operation: stored,
    summary,
    approverIds: workflow.approverIds,
    requiredApprovals: workflow.requiredApprovals,
    expiresInHours: workflow.expiresInHours,
  });
}

// --- Workflow settings ------------------------------------------------------------------------

export async function listApprovalWorkflows(user: SessionUser, organizationId: string): Promise<ApprovalWorkflowRow[]> {
  await requireOrganizationAdmin(user, organizationId);
  const rows = await prisma.approvalWorkflow.findMany({ where: { organizationId }, orderBy: { action: "asc" } });
  return rows.map((row) => ({
    action: row.action as ConfigurableApprovalAction,
    enabled: row.enabled,
    requiredApprovals: row.requiredApprovals,
    approverIds: row.approverIds,
    expiresInHours: row.expiresInHours,
  }));
}

async function writeWorkflow(organizationId: string, actorId: string, action: ConfigurableApprovalAction, settings: WorkflowSettings): Promise<ApprovalWorkflowRow> {
  const admins = await adminIds(organizationId);
  if (settings.enabled && settings.approverIds.some((id) => !admins.includes(id))) {
    throw new UnprocessableError("Every approver must be an organization admin.", "APPROVER_NOT_ADMIN");
  }
  await prisma.$transaction([
    prisma.approvalWorkflow.upsert({
      where: { organizationId_action: { organizationId, action } },
      create: { organizationId, action, ...settings },
      update: settings,
    }),
    prisma.organizationAuditEvent.create({
      data: { organizationId, actorId, action: "approval.workflow-saved", summary: `${settings.enabled ? "Updated" : "Turned off"} the approval workflow for ${action}.`, metadata: { action, ...settings } },
    }),
  ]);
  return { action, ...settings };
}

export async function saveApprovalWorkflow(
  user: SessionUser,
  organizationId: string,
  action: ConfigurableApprovalAction,
  input: WorkflowSettings,
): Promise<SaveApprovalWorkflowResult> {
  await requireOrganizationAdmin(user, organizationId);
  const settings: WorkflowSettings = {
    enabled: input.enabled,
    requiredApprovals: input.requiredApprovals,
    approverIds: [...new Set(input.approverIds)],
    expiresInHours: input.expiresInHours ?? DEFAULT_EXPIRY_HOURS,
  };
  const admins = await adminIds(organizationId);
  if (settings.enabled && settings.approverIds.some((id) => !admins.includes(id))) {
    throw new UnprocessableError("Every approver must be an organization admin.", "APPROVER_NOT_ADMIN");
  }

  const current = await prisma.approvalWorkflow.findUnique({ where: { organizationId_action: { organizationId, action } } });
  if (current?.enabled) {
    // Prefer the assigned approvers. If none are left, any other admin can unblock the workflow;
    // with no other admin at all there is nobody to ask, so the change applies directly.
    let pool = eligibleApprovers(current.approverIds, admins, user.id, null);
    if (pool.length === 0) pool = admins.filter((id) => id !== user.id);
    if (pool.length > 0) {
      const request = await createRequest({
        user,
        organizationId,
        operation: { action: "WORKFLOW_CHANGE", target: action, settings },
        summary: `${settings.enabled ? "Change" : "Turn off"} the approval workflow for ${action}`,
        approverIds: pool,
        requiredApprovals: Math.min(current.requiredApprovals, pool.length),
        expiresInHours: current.expiresInHours,
      });
      return { workflow: null, request };
    }
  }

  return { workflow: await writeWorkflow(organizationId, user.id, action, settings), request: null };
}

// --- Reviewing --------------------------------------------------------------------------------

export async function listApprovalRequests(user: SessionUser, organizationId: string): Promise<ApprovalRequestRow[]> {
  await requireOrganizationAdmin(user, organizationId);
  await expireApprovalRequests(new Date(), organizationId);
  const [rows, admins] = await Promise.all([
    prisma.approvalRequest.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { decisions: { orderBy: { createdAt: "asc" } } },
    }),
    adminIds(organizationId),
  ]);
  return rows.map((row) => toRow(row, user.id, admins));
}

export async function decideApprovalRequest(
  user: SessionUser,
  organizationId: string,
  requestId: string,
  input: { verdict: "APPROVE" | "REJECT"; comment?: string },
): Promise<ApprovalRequestRow> {
  await requireOrganizationAdmin(user, organizationId);

  const outcome = await prisma.$transaction(async (tx) => {
    // Lock the request row, so simultaneous decisions are counted one at a time.
    await tx.$queryRaw`SELECT "id" FROM "ApprovalRequest" WHERE "id" = ${requestId} FOR UPDATE`;
    const request = await tx.approvalRequest.findFirst({ where: { id: requestId, organizationId }, include: { decisions: true } });
    if (!request) throw new NotFoundError("Approval request not found.");
    if (request.status !== "PENDING") throw new ConflictError("This request is already closed.", "APPROVAL_CLOSED");

    const now = new Date();
    if (request.expiresAt <= now) {
      await tx.approvalRequest.update({ where: { id: requestId }, data: { status: "EXPIRED", openKey: null, resolvedAt: now } });
      return "EXPIRED" as const;
    }

    const operation = request.payload as unknown as StoredOperation;
    const eligible = eligibleApprovers(request.approverIds, await adminIds(organizationId, tx), request.requestedById, targetUserId(operation));
    if (!eligible.includes(user.id)) throw new ForbiddenError("You cannot decide this request.", "APPROVAL_NOT_ALLOWED");
    if (request.decisions.some((decision) => decision.approverId === user.id)) {
      throw new ConflictError("You have already decided this request.", "APPROVAL_ALREADY_DECIDED");
    }

    await tx.approvalDecision.create({ data: { requestId, approverId: user.id, verdict: input.verdict, comment: input.comment ?? null } });
    await tx.organizationAuditEvent.create({
      data: {
        organizationId,
        actorId: user.id,
        action: input.verdict === "APPROVE" ? "approval.approved" : "approval.rejected",
        summary: `${input.verdict === "APPROVE" ? "Approved" : "Rejected"}: ${request.summary}`,
        metadata: { requestId },
      },
    });

    if (input.verdict === "REJECT") {
      await tx.approvalRequest.update({ where: { id: requestId }, data: { status: "REJECTED", openKey: null, resolvedAt: now } });
      return "REJECTED" as const;
    }

    // Approvals from people who have since stopped being admins do not count.
    const approvals = 1 + request.decisions.filter((decision) => decision.verdict === "APPROVE" && eligible.includes(decision.approverId)).length;
    if (approvals < request.requiredApprovals) return "PENDING" as const;
    await tx.approvalRequest.update({ where: { id: requestId }, data: { status: "APPROVED", resolvedAt: now } });
    return "APPROVED" as const;
  });

  if (outcome === "EXPIRED") throw new ConflictError("This request has expired.", "APPROVAL_EXPIRED");
  if (outcome === "APPROVED") await executeApprovalRequest(requestId);
  if (outcome === "REJECTED") await dispatchNotification(() => notifyApprovalDecided(requestId));
  return loadRow(requestId, user.id);
}

/** Only the requester can withdraw, so the subject of a request cannot make it disappear. */
export async function cancelApprovalRequest(user: SessionUser, organizationId: string, requestId: string): Promise<ApprovalRequestRow> {
  await requireOrganizationAdmin(user, organizationId);
  const { count } = await prisma.approvalRequest.updateMany({
    where: { id: requestId, organizationId, requestedById: user.id, status: "PENDING" },
    data: { status: "CANCELLED", openKey: null, resolvedAt: new Date() },
  });
  if (!count) throw new NotFoundError("You have no open request with that id.");
  await prisma.organizationAuditEvent.create({
    data: { organizationId, actorId: user.id, action: "approval.cancelled", summary: "An approval request was withdrawn.", metadata: { requestId } },
  });
  return loadRow(requestId, user.id);
}

// --- Execution --------------------------------------------------------------------------------

async function applyOperation(requester: SessionUser, organizationId: string, operation: StoredOperation): Promise<void> {
  // Each service call re-checks that the requester is still an admin.
  await requireOrganizationAdmin(requester, organizationId);
  switch (operation.action) {
    case "MEMBER_ROLE_CHANGE": {
      const member = await memberLabel(organizationId, operation.userId);
      if (member.role !== operation.fromRole) throw new ConflictError("This person's role changed after the request was made.");
      await changeMemberRole(requester, organizationId, operation.userId, operation.role);
      return;
    }
    case "MEMBER_REMOVE":
      await removeMember(requester, organizationId, operation.userId);
      return;
    case "ADMIN_INVITE":
      // The link then appears in the organisation's open invites.
      await createInvite(requester, organizationId, { role: "ADMIN", email: operation.email });
      return;
    case "EMAIL_DOMAIN_CHANGE":
      await setOrganizationEmailDomain(requester, organizationId, operation.emailDomain);
      return;
    case "WORKFLOW_CHANGE":
      await writeWorkflow(organizationId, requester.id, operation.target, operation.settings);
      return;
  }
}

/** Runs an APPROVED request. Claiming it first means only one caller can ever run it. */
export async function executeApprovalRequest(requestId: string): Promise<void> {
  const claimed = await prisma.approvalRequest.updateMany({
    where: { id: requestId, status: "APPROVED" },
    data: { status: "EXECUTING" },
  });
  if (!claimed.count) return;

  const request = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: requestId } });
  let failureReason: string | null = null;
  try {
    const user = await prisma.user.findUnique({
      where: { id: request.requestedById },
      select: { id: true, email: true, name: true, image: true, role: true, emailVerified: true, suspendedAt: true },
    });
    if (!user || user.suspendedAt) throw new ForbiddenError("The requester's account is no longer active.");
    await applyOperation({ ...user, testerEnabled: false }, request.organizationId, request.payload as unknown as StoredOperation);
  } catch (error) {
    logger.error({ err: error, requestId }, "[approvals] execution failed");
    failureReason = isAppError(error) ? error.message : "The action could not be completed.";
  }

  const status = failureReason ? "FAILED" : "EXECUTED";
  await prisma.$transaction([
    prisma.approvalRequest.update({
      where: { id: requestId },
      data: { status, openKey: null, failureReason, executedAt: failureReason ? null : new Date() },
    }),
    prisma.organizationAuditEvent.create({
      data: {
        organizationId: request.organizationId,
        actorId: request.requestedById,
        action: failureReason ? "approval.failed" : "approval.executed",
        summary: `${failureReason ? "Could not run" : "Ran"} approved action: ${request.summary}`,
        metadata: { requestId, failureReason },
      },
    }),
  ]);
  await dispatchNotification(() => notifyApprovalDecided(requestId));
}

// --- Expiry and recovery ----------------------------------------------------------------------

/** An expired request is closed and nothing is applied; the requester submits again if still needed. */
export async function expireApprovalRequests(now = new Date(), organizationId?: string): Promise<number> {
  const { count } = await prisma.approvalRequest.updateMany({
    where: { status: "PENDING", expiresAt: { lte: now }, ...(organizationId ? { organizationId } : {}) },
    data: { status: "EXPIRED", openKey: null, resolvedAt: now },
  });
  return count;
}

/** Scheduled job: expire old requests and recover ones interrupted by a restart. */
export async function runApprovalSweep(now = new Date()) {
  const expired = await expireApprovalRequests(now);

  // Approved but never claimed: safe to run.
  const waiting = await prisma.approvalRequest.findMany({ where: { status: "APPROVED" }, select: { id: true }, take: 50 });
  for (const request of waiting) await executeApprovalRequest(request.id);

  // Claimed but never finished: the action may or may not have applied, so never retry it blindly.
  const stuck = await prisma.approvalRequest.updateMany({
    where: { status: "EXECUTING", updatedAt: { lt: new Date(now.getTime() - STUCK_EXECUTION_MS) } },
    data: { status: "FAILED", openKey: null, failureReason: "Execution was interrupted. Check whether the change applied before trying again." },
  });

  return { expired, resumed: waiting.length, interrupted: stuck.count };
}
