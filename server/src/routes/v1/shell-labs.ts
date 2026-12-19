import { Router } from "express";
import * as shellLabs from "../../controllers/shell-labs.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { userRateLimit } from "../../middlewares/rate-limit.js";
import { requireVerified } from "../../middlewares/require-verified.js";
import { validateBody } from "../../middlewares/validate.js";
import { codespaceAuthorizeBody, codespaceExchangeBody, codespaceReportBody, hostedCheckBody, hostedTerminalBody } from "../../validations/shell-labs.js";

// Shell labs for the signed-in desktop app. The app runs the checks, so the whole
// lab (checks and solutions) is sent, as the bundled files were before.
const router = Router();

// Public: names, summaries and step goals only, so the website can list the labs before sign-in.
router.get("/public", shellLabs.listPublic);

// A Codespace is not a signed-in browser: it swaps a one-time code for a token that can only report
// this lab's steps. These two routes come before the sign-in wall and check that token themselves.
// Codespaces leave from GitHub's shared addresses, so many learners can share one IP: the exchange limit is
// generous (a code is 256 random bits and works once, so guessing is not the worry), and a report is limited per
// learner and lab inside the service once its token is known, never per address or per raw token.
router.post("/codespaces/exchange", userRateLimit({ scope: "codespace-exchange", max: 60 }), validateBody(codespaceExchangeBody), shellLabs.codespaceExchange);
router.post("/codespaces/report", validateBody(codespaceReportBody), shellLabs.codespaceReport);

router.use(authenticate, requireVerified);

// Hosted labs run on Community Cloud's lab machines, which cost money while they run, so each
// learner has limits: starts, checks (the lab page checks the open step every few seconds) and
// terminals (one per connection, more when the connection drops).
const hostedStartLimiter = userRateLimit({
  scope: "hosted-lab-start",
  max: 10,
  windowMs: 10 * 60_000,
  message: "You started labs many times in a few minutes. Please wait a moment and try again.",
});
const hostedCheckLimiter = userRateLimit({ scope: "hosted-lab-check", max: 40 });
const hostedTerminalLimiter = userRateLimit({ scope: "hosted-lab-terminal", max: 20 });

router.get("/version", shellLabs.version);
router.get("/browser/:slug", shellLabs.browserLab);
router.get("/hosted/labs/:slug", shellLabs.hostedLab);
router.post("/hosted/labs/:slug/start", hostedStartLimiter, shellLabs.startHosted);
router.get("/hosted/sessions/:id", shellLabs.hostedStatus);
router.post("/hosted/sessions/:id/check", hostedCheckLimiter, validateBody(hostedCheckBody), shellLabs.checkHosted);
router.post("/hosted/sessions/:id/terminal", hostedTerminalLimiter, validateBody(hostedTerminalBody), shellLabs.hostedTerminal);
router.delete("/hosted/sessions/:id", shellLabs.stopHosted);
router.get("/codespaces/labs/:slug", shellLabs.codespaceLab);
router.post("/codespaces/authorize", userRateLimit({ scope: "codespace-authorize", max: 10 }), validateBody(codespaceAuthorizeBody), shellLabs.codespaceAuthorize);
router.get("/codespaces/labs/:slug/grade", userRateLimit({ scope: "codespace-grade", max: 30 }), shellLabs.codespaceGrade);
router.get("/progress", shellLabs.progress);
router.put("/progress/:slug", shellLabs.saveProgress);
router.get("/", shellLabs.list);

export default router;
