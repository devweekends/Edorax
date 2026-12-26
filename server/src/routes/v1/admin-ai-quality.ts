import { Router } from "express";
import * as controller from "../../controllers/ai-quality.js";
import { userRateLimit } from "../../middlewares/rate-limit.js";
import { validate } from "../../middlewares/validate.js";
import {
  aiQualityRangeQuery,
  frequentQuestionsQuery,
  interactionParams,
  interactionsQuery,
  reviewBody,
} from "../../validations/ai-quality.js";

// Mounted at /api/v1/admin/ai-quality. The admin router above already requires an authenticated platform
// administrator, so nothing here is reachable by learners, mentors or organisation admins.
const router = Router();

router.get("/overview", validate({ query: aiQualityRangeQuery }), controller.overview);
router.get("/frequent-questions", validate({ query: frequentQuestionsQuery }), controller.frequentQuestions);
router.get("/learning-issues", validate({ query: aiQualityRangeQuery }), controller.learningIssues);
router.get("/interactions", validate({ query: interactionsQuery }), controller.interactions);
router.get("/interactions/:questionId", validate({ params: interactionParams }), controller.interaction);
router.post(
  "/interactions/:questionId/evaluate",
  validate({ params: interactionParams }),
  userRateLimit({ scope: "admin-ai-qa-evaluate", max: 10, message: "You are running evaluations quickly. Wait a minute and try again." }),
  controller.evaluate
);
router.put("/interactions/:questionId/review", validate({ params: interactionParams, body: reviewBody }), controller.review);

export default router;
