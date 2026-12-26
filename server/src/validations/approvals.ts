import { z } from "zod";
import { CONFIGURABLE_APPROVAL_ACTIONS } from "../shared/api/approvals.js";
import { id } from "./common.js";

export const approvalWorkflowParams = z.object({ organizationId: id, action: z.enum(CONFIGURABLE_APPROVAL_ACTIONS) });
export const approvalRequestParams = z.object({ organizationId: id, requestId: id });

export const saveApprovalWorkflowBody = z.object({
  enabled: z.boolean(),
  requiredApprovals: z.number().int().min(1).max(10),
  approverIds: z.array(id).min(1).max(50),
  expiresInHours: z.number().int().min(1).max(720).default(72),
}).refine((value) => new Set(value.approverIds).size >= value.requiredApprovals, {
  message: "Assign at least as many approvers as the number of approvals required.",
  path: ["approverIds"],
});

export const approvalDecisionBody = z.object({
  verdict: z.enum(["APPROVE", "REJECT"]),
  comment: z.string().trim().max(500).optional(),
});
