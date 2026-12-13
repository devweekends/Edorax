import { Router } from "express";
import * as chapters from "../../controllers/chapters.js";
import * as integrity from "../../controllers/integrity.js";
import { authenticate, optionalAuth } from "../../middlewares/authenticate.js";
import { requireVerified } from "../../middlewares/require-verified.js";
import { userRateLimit } from "../../middlewares/rate-limit.js";
import { validate, validateParams } from "../../middlewares/validate.js";
import {
  askChapterBody,
  chapterCheckpointsBody,
  chapterDiagramBody,
  chapterParams,
  chapterTeachBackEvaluateBody,
  chapterTeachBackPromptBody,
  checklistItemBody,
  checklistItemParams,
  headingNoteBody,
  headingNoteParams,
  highlightCreateBody,
  learningLogBody,
  practiceQuizCheckBody,
  practiceQuizGenerateBody,
  quizSubmitBody,
} from "../../validations/chapters.js";

const router = Router();

router.post(
  "/:chapterId/quiz/submit",
  optionalAuth,
  validate({ params: chapterParams, body: quizSubmitBody }),
  userRateLimit({
    scope: "quiz-submit",
    max: 10,
    keyFrom: (req) => req.params.chapterId as string,
    message: "Too many quiz submissions. Please wait a moment.",
  }),
  chapters.submitQuiz
);

// Learner progress on a chapter: completion, checklist ticks, reflections, margin notes.
const learner = [authenticate, requireVerified] as const;
router.get("/:chapterId/quiz", ...learner, validateParams(chapterParams), chapters.quizState);
router.post("/:chapterId/integrity", ...learner, validateParams(chapterParams), integrity.openAttempt);
router.post(
  "/:chapterId/secure-launch",
  ...learner,
  validateParams(chapterParams),
  userRateLimit({
    scope: "secure-launch",
    max: 10,
    keyFrom: (req) => req.params.chapterId as string,
    message: "Too many exam launches. Wait a moment.",
  }),
  integrity.secureLaunch,
);

router.post("/:chapterId/complete", ...learner, validateParams(chapterParams), chapters.complete);
router.put("/:chapterId/checklist/:itemId", ...learner, validate({ params: checklistItemParams, body: checklistItemBody }), chapters.putChecklistItem);
router.put("/:chapterId/learning-log", ...learner, validate({ params: chapterParams, body: learningLogBody }), chapters.putLearningLog);
router.get("/:chapterId/earlier-answers", ...learner, validateParams(chapterParams), chapters.getEarlierAnswers);
router.put("/:chapterId/notes/:headingId", ...learner, validate({ params: headingNoteParams, body: headingNoteBody }), chapters.putHeadingNote);

// Learner highlights on a chapter (private annotations). Update and delete are by highlight id only: /api/v1/learner/highlights/:highlightId.
router.get("/:chapterId/highlights", ...learner, validateParams(chapterParams), chapters.getHighlights);
router.post(
  "/:chapterId/highlights",
  ...learner,
  validate({ params: chapterParams, body: highlightCreateBody }),
  userRateLimit({ scope: "highlight-create", max: 30, message: "You are highlighting quickly. Wait a minute and try again." }),
  chapters.postHighlight
);

// Ask about this chapter. Access is checked in the service (same rules as blocks); the daily and
// platform limits are counted in the database, and this limiter only blunts a burst before it gets there.
router.get("/:chapterId/ask", ...learner, validateParams(chapterParams), chapters.askStatus);
router.post(
  "/:chapterId/ask",
  ...learner,
  validate({ params: chapterParams, body: askChapterBody }),
  userRateLimit({ scope: "chapter-ask", max: 10, message: "You are asking quickly. Wait a minute and try again." }),
  chapters.ask
);
router.post(
  "/:chapterId/practice-quiz",
  ...learner,
  validate({ params: chapterParams, body: practiceQuizGenerateBody }),
  userRateLimit({ scope: "chapter-practice-quiz", max: 10, message: "You are generating quizzes quickly. Wait a minute and try again." }),
  chapters.generatePracticeQuizHandler
);
router.post(
  "/:chapterId/practice-quiz/check",
  ...learner,
  validate({ params: chapterParams, body: practiceQuizCheckBody }),
  userRateLimit({ scope: "chapter-practice-quiz-check", max: 30, message: "Too many checks. Wait a moment and try again." }),
  chapters.checkPracticeQuizHandler
);
router.post(
  "/:chapterId/diagram",
  ...learner,
  validate({ params: chapterParams, body: chapterDiagramBody }),
  userRateLimit({ scope: "chapter-diagram", max: 10, message: "You are generating diagrams quickly. Wait a minute and try again." }),
  chapters.generateChapterDiagramHandler
);
router.post(
  "/:chapterId/checkpoints",
  ...learner,
  validate({ params: chapterParams, body: chapterCheckpointsBody }),
  userRateLimit({ scope: "chapter-checkpoints", max: 10, message: "You are planning checkpoints quickly. Wait a minute and try again." }),
  chapters.planChapterCheckpointsHandler
);
router.post(
  "/:chapterId/teach-back/prompt",
  ...learner,
  validate({ params: chapterParams, body: chapterTeachBackPromptBody }),
  userRateLimit({ scope: "chapter-teach-back-prompt", max: 15, message: "You are requesting teach-back prompts quickly. Wait a minute and try again." }),
  chapters.generateChapterTeachBackPromptHandler
);
router.post(
  "/:chapterId/teach-back/evaluate",
  ...learner,
  validate({ params: chapterParams, body: chapterTeachBackEvaluateBody }),
  userRateLimit({ scope: "chapter-teach-back-eval", max: 20, message: "You are checking teach-back answers quickly. Wait a minute and try again." }),
  chapters.evaluateChapterTeachBackHandler
);

export default router;
