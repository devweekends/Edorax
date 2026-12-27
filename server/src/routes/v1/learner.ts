import { Router } from "express";
import * as learner from "../../controllers/learner.js";
import * as chapters from "../../controllers/chapters.js";
import * as aiCredential from "../../controllers/ai-credential.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { userRateLimit } from "../../middlewares/rate-limit.js";
import { requireVerified } from "../../middlewares/require-verified.js";
import { validate, validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { aiCredentialModelBody, aiCredentialModelsQuery, aiCredentialSaveBody } from "../../validations/ai.js";
import {
  gamificationPreferencesBody,
  instructorAccessRequestBody,
  leaderboardHubQuery,
  leaderboardQuery,
  profileBody,
  publicProfileBody,
  reviewDigestUpdateBody,
  rewardsActiveBody,
  streakMilestoneParams,
  tutorBookmarkBody,
  tutorMasteryOutcomeBody,
  tutorPersonalizationProfileBody,
  weeklyGoalBody,
  firstRunBody,
} from "../../validations/learner.js";
import { highlightIdParams, highlightUpdateBody } from "../../validations/chapters.js";
import { ok } from "../../utils/responses.js";
import { loadLearnerKudos, markLearnerKudosSeen } from "../../services/kudos/service.js";

// Everything the signed-in learner sees about themselves.
const router = Router();

router.use(authenticate, requireVerified);

router.get("/workspace", learner.workspace);
router.get("/dashboard", learner.dashboard);
router.get("/org-training", learner.orgTraining);
router.get("/habit", learner.habit);
router.get("/progress", learner.progress);
router.put("/weekly-goal", validateBody(weeklyGoalBody), learner.putWeeklyGoal);
router.put("/first-run", validateBody(firstRunBody), learner.putFirstRun);
router.delete("/weekly-goal", learner.deleteWeeklyGoal);
router.post("/streak-milestones/:milestone/acknowledge", validateParams(streakMilestoneParams), learner.acknowledgeStreakMilestone);
router.get("/streak-popup", learner.streakPopup);
// Kudos from instructors and for milestones, newest first, with how many are new.
router.get("/kudos", async (req, res) => {
  ok(res, await loadLearnerKudos(req.user!.id));
});
router.post("/kudos/seen", async (req, res) => {
  ok(res, await markLearnerKudosSeen(req.user!.id));
});
router.post("/streak-popup/dismiss", learner.dismissStreakPopupHandler);
router.get("/gamification", learner.gamification);
router.patch("/gamification", validateBody(gamificationPreferencesBody), learner.patchGamification);
router.get("/leaderboard", validateQuery(leaderboardQuery), learner.leaderboard);
router.get("/leaderboards", validateQuery(leaderboardHubQuery), learner.leaderboards);
router.get("/rewards", learner.rewards);
router.post("/rewards/:rewardId/purchase", learner.purchaseReward);
router.post("/rewards/:rewardId/use", learner.rewardsUse);
router.get("/quests", learner.quests);
router.post("/quests/:questId/claim", learner.questsClaim);
router.post("/achievements/:achievementId/claim", learner.achievementClaim);
router.patch("/rewards/active", validateBody(rewardsActiveBody), learner.rewardsActive);
router.get("/profile", learner.profile);
router.get("/highlights", learner.highlights);
router.get("/notebook", learner.notebook);
router.get("/review-digest", learner.reviewDigestGet);
router.put("/review-digest", validateBody(reviewDigestUpdateBody), learner.reviewDigestPut);
router.post(
  "/review-digest/send-now",
  userRateLimit({
    scope: "review-digest-send-now",
    max: 3,
    windowMs: 15 * 60_000,
    message: "You just requested a review email preview. Try again in a few minutes.",
  }),
  learner.reviewDigestSendNow,
);
router.patch("/highlights/:highlightId", validate({ params: highlightIdParams, body: highlightUpdateBody }), chapters.patchHighlight);
router.delete("/highlights/:highlightId", validateParams(highlightIdParams), chapters.deleteHighlight);
router.get("/public-profile", learner.publicProfileGet);
router.patch("/public-profile", validateBody(publicProfileBody), learner.publicProfilePatch);
router.get("/my-profile", learner.myProfileGet);
router.patch("/profile", validateBody(profileBody), learner.patchProfile);
router.get("/tutor-personalization", learner.tutorPersonalizationGet);
router.put(
  "/tutor-personalization",
  userRateLimit({ scope: "tutor-personalization-put", max: 30, message: "Too many personalization updates. Please wait a moment." }),
  validateBody(tutorPersonalizationProfileBody),
  learner.tutorPersonalizationPut
);
router.post(
  "/tutor-personalization/mastery",
  userRateLimit({ scope: "tutor-mastery", max: 60, message: "Too many mastery updates. Please wait a moment." }),
  validateBody(tutorMasteryOutcomeBody),
  learner.tutorPersonalizationMasteryPost
);
router.delete(
  "/tutor-personalization/mastery",
  userRateLimit({ scope: "tutor-mastery-delete", max: 15, message: "Too many mastery resets. Please wait a moment." }),
  learner.tutorPersonalizationMasteryDelete
);
router.put(
  "/tutor-personalization/bookmark",
  userRateLimit({ scope: "tutor-bookmark", max: 60, message: "Too many bookmark updates. Please wait a moment." }),
  validateBody(tutorBookmarkBody),
  learner.tutorPersonalizationBookmarkPut
);
router.post("/instructor-access-requests", validateBody(instructorAccessRequestBody), learner.requestInstructor);

// The learner's own OpenRouter key for AI interviews. Saving and testing each
// make one request to OpenRouter, so both share a per-user limit.
const aiKeyCheckLimit = userRateLimit({
  scope: "ai-key-check",
  max: 6,
  windowMs: 10 * 60_000,
  message: "Too many key checks. Wait a few minutes and try again.",
});
const aiModelListLimit = userRateLimit({
  scope: "ai-model-list",
  max: 30,
  windowMs: 5 * 60_000,
  message: "Too many model list requests. Wait a moment and try again.",
});
router.get("/ai-credential", aiCredential.status);
router.get("/ai-credential/models", aiModelListLimit, validateQuery(aiCredentialModelsQuery), aiCredential.models);
router.put("/ai-credential", aiKeyCheckLimit, validateBody(aiCredentialSaveBody), aiCredential.save);
router.patch("/ai-credential", validateBody(aiCredentialModelBody), aiCredential.updateModel);
router.post("/ai-credential/test", aiKeyCheckLimit, aiCredential.test);
router.delete("/ai-credential", aiCredential.remove);

export default router;
