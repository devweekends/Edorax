import { Router } from "express";
import * as visualLabs from "../../controllers/visual-labs.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { userRateLimit } from "../../middlewares/rate-limit.js";
import { requireVerified } from "../../middlewares/require-verified.js";
import { validateBody } from "../../middlewares/validate.js";
import { saveVisualLabProgressBody } from "../../validations/visual-labs.js";

const router = Router();

router.use(authenticate, requireVerified);

const saveLimiter = userRateLimit({
  scope: "visual-lab-save",
  max: 60,
  windowMs: 60_000,
  message: "Too many lab saves in a minute. Please wait a moment and try again.",
});

router.get("/progress", visualLabs.listProgress);
router.get("/progress/:slug", visualLabs.getProgress);
router.put("/progress/:slug", saveLimiter, validateBody(saveVisualLabProgressBody), visualLabs.saveProgress);

export default router;
