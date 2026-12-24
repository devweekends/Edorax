import type { Request, Response } from "express";
import * as visualLabs from "../services/visual-labs.service.js";
import type { SaveVisualLabProgressInput } from "../validations/visual-labs.js";
import { ok } from "../utils/responses.js";

// GET /api/v1/visual-labs/progress
export async function listProgress(req: Request, res: Response) {
  ok(res, { progress: await visualLabs.listVisualLabProgress(req.user!.id) });
}

// GET /api/v1/visual-labs/progress/:slug
export async function getProgress(req: Request, res: Response) {
  ok(res, { progress: await visualLabs.getVisualLabProgress(req.user!.id, String(req.params.slug)) });
}

// PUT /api/v1/visual-labs/progress/:slug
export async function saveProgress(req: Request, res: Response) {
  const result = await visualLabs.saveVisualLabProgress(
    req.user!.id,
    String(req.params.slug),
    req.body as SaveVisualLabProgressInput
  );
  ok(res, result);
}
