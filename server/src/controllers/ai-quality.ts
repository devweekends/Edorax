import type { Request, Response } from "express";
import * as aiQuality from "../services/admin/ai-quality.js";
import type { AiQualityRangeQuery, FrequentQuestionsQuery, InteractionsQuery, ReviewBody } from "../validations/ai-quality.js";
import { ok } from "../utils/responses.js";

// AI answer quality for platform administrators (docs/18-ai-answer-quality.mdx). Every handler runs behind
// authenticate + requireAdmin, mounted under /api/v1/admin/ai-quality.

const actor = (req: Request) => ({ id: req.user!.id, email: req.user!.email });
const questionId = (req: Request) => req.params.questionId as string;

// GET /api/v1/admin/ai-quality/overview
export async function overview(req: Request, res: Response) {
  ok(res, await aiQuality.loadOverview(req.query as AiQualityRangeQuery));
}

// GET /api/v1/admin/ai-quality/frequent-questions
export async function frequentQuestions(req: Request, res: Response) {
  ok(res, await aiQuality.loadFrequentQuestions(req.query as unknown as FrequentQuestionsQuery));
}

// GET /api/v1/admin/ai-quality/learning-issues
export async function learningIssues(req: Request, res: Response) {
  ok(res, await aiQuality.loadLearningIssues(req.query as AiQualityRangeQuery));
}

// GET /api/v1/admin/ai-quality/interactions: no answers in the list, only excerpts.
export async function interactions(req: Request, res: Response) {
  ok(res, await aiQuality.listInteractions(req.query as InteractionsQuery));
}

// GET /api/v1/admin/ai-quality/interactions/:questionId: full text; the view is audited.
export async function interaction(req: Request, res: Response) {
  ok(res, await aiQuality.viewInteraction(questionId(req), actor(req)));
}

// POST /api/v1/admin/ai-quality/interactions/:questionId/evaluate
export async function evaluate(req: Request, res: Response) {
  ok(res, await aiQuality.evaluateInteraction(questionId(req), actor(req)));
}

// PUT /api/v1/admin/ai-quality/interactions/:questionId/review
export async function review(req: Request, res: Response) {
  ok(res, await aiQuality.reviewInteraction(questionId(req), actor(req), req.body as ReviewBody));
}
