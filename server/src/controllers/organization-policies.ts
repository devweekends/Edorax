import type { Request, Response } from "express";
import { getOrganizationPolicy, setPlatformPolicyOverrides } from "../services/organizations/policies.js";
import { ok } from "../utils/responses.js";

const orgId = (req: Request) => req.params.orgId as string;

export async function getOrganizationPolicyOverrides(req: Request, res: Response) {
  ok(res, await getOrganizationPolicy(orgId(req)));
}

export async function setOrganizationPolicyOverrides(req: Request, res: Response) {
  ok(res, await setPlatformPolicyOverrides(orgId(req), req.user!.id, req.body.overrides));
}
