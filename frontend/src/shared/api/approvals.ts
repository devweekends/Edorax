// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Wire contract for organization approval workflows
// (/api/v1/organizations/:organizationId/approval-workflows and /approvals).

export const CONFIGURABLE_APPROVAL_ACTIONS = ["MEMBER_ROLE_CHANGE", "MEMBER_REMOVE", "ADMIN_INVITE", "EMAIL_DOMAIN_CHANGE"] as const;
export type ConfigurableApprovalAction = (typeof CONFIGURABLE_APPROVAL_ACTIONS)[number];
export type ApprovalActionName = ConfigurableApprovalAction | "WORKFLOW_CHANGE";

export type ApprovalStatusName = "PENDING" | "APPROVED" | "EXECUTING" | "EXECUTED" | "REJECTED" | "EXPIRED" | "CANCELLED" | "FAILED";

export type ApprovalWorkflowRow = {
  action: ConfigurableApprovalAction;
  enabled: boolean;
  requiredApprovals: number;
  approverIds: string[];
  expiresInHours: number;
};

export type ApprovalDecisionRow = {
  approverId: string;
  verdict: "APPROVE" | "REJECT";
  comment: string | null;
  createdAt: string;
};

export type ApprovalRequestRow = {
  id: string;
  action: ApprovalActionName;
  summary: string;
  status: ApprovalStatusName;
  requestedById: string;
  requiredApprovals: number;
  approverIds: string[];
  decisions: ApprovalDecisionRow[];
  /** Whether the signed-in admin may approve or reject this request now. */
  canDecide: boolean;
  expiresAt: string;
  createdAt: string;
  resolvedAt: string | null;
  executedAt: string | null;
  failureReason: string | null;
};

/** Returned with HTTP 202 when an action was held for approval instead of applied. */
export type ApprovalPendingResult = { approvalRequest: ApprovalRequestRow };

/** `request` is set when changing the workflow itself needs approval. */
export type SaveApprovalWorkflowResult = { workflow: ApprovalWorkflowRow | null; request: ApprovalRequestRow | null };
