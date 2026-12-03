import type { Request, Response } from "express";
import { noContent, ok } from "../utils/responses.js";
import {
  deleteAiCredential,
  getAiCredentialStatus,
  listAiModelsForUser,
  saveAiCredential,
  testAiCredential,
  updateAiCredentialModel,
} from "../services/ai/credentials.js";

// The learner's own AI provider key. Responses carry status or model catalogs only, never the key.

// GET /api/v1/learner/ai-credential
export async function status(req: Request, res: Response) {
  ok(res, await getAiCredentialStatus(req.user!.id));
}

// GET /api/v1/learner/ai-credential/models
export async function models(req: Request, res: Response) {
  const provider = (req.query as { provider?: "OPENROUTER" | "GEMINI" | "ANTHROPIC" }).provider;
  ok(res, await listAiModelsForUser(req.user!.id, provider));
}

// PUT /api/v1/learner/ai-credential
export async function save(req: Request, res: Response) {
  const { provider, apiKey, model } = req.body as { provider: "OPENROUTER" | "GEMINI" | "ANTHROPIC"; apiKey: string; model?: string | null };
  ok(res, await saveAiCredential(req.user!.id, { provider, apiKey, model }));
}

// PATCH /api/v1/learner/ai-credential
export async function updateModel(req: Request, res: Response) {
  ok(res, await updateAiCredentialModel(req.user!.id, (req.body as { model: string | null }).model));
}

// POST /api/v1/learner/ai-credential/test
export async function test(req: Request, res: Response) {
  ok(res, await testAiCredential(req.user!.id));
}

// DELETE /api/v1/learner/ai-credential
export async function remove(req: Request, res: Response) {
  await deleteAiCredential(req.user!.id);
  noContent(res);
}
