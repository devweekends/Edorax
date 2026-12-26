import type { Request, Response } from "express";
import type { ConfigurableApprovalAction } from "../shared/api/approvals.js";
import * as approvals from "../services/approvals/engine.js";
import { ok } from "../utils/responses.js";

const param = (req: Request, name: string) => req.params[name] as string;

export async function listWorkflows(req: Request, res: Response) {
  ok(res, await approvals.listApprovalWorkflows(req.user!, param(req, "organizationId")));
}

export async function saveWorkflow(req: Request, res: Response) {
  const result = await approvals.saveApprovalWorkflow(req.user!, param(req, "organizationId"), param(req, "action") as ConfigurableApprovalAction, req.body);
  ok(res, result, { status: result.request ? 202 : 200 });
}

export async function listRequests(req: Request, res: Response) {
  ok(res, await approvals.listApprovalRequests(req.user!, param(req, "organizationId")));
}

export async function decide(req: Request, res: Response) {
  ok(res, await approvals.decideApprovalRequest(req.user!, param(req, "organizationId"), param(req, "requestId"), req.body));
}

export async function cancel(req: Request, res: Response) {
  ok(res, await approvals.cancelApprovalRequest(req.user!, param(req, "organizationId"), param(req, "requestId")));
}
