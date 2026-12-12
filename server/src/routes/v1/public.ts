import { Router } from "express";
import type { Request, Response } from "express";
import { ok } from "../../utils/responses.js";
import { z } from "zod";
import { loadPublicProfile } from "../../services/profile/public-profile.js";
import { DEMO_QUESTION_IDS, answerDemoQuestion } from "../../services/ai/home-demo/service.js";
import { BadRequestError } from "../../utils/errors.js";
import { applyReviewDigestAction } from "../../services/review-digest/service.js";
import { appBaseUrl } from "../../services/email/send.js";
import { escapeHtml } from "../../services/email/format.js";

// Unauthenticated, read-only Career Identity pages. Only curated public fields are returned; a
// learner who has not opted in (profilePublic) yields 404, never a leak.
const router = Router();

router.get("/profiles/:slug", async (req: Request, res: Response) => {
  ok(res, await loadPublicProfile(String(req.params.slug)));
});

// The home page's AI demo. The body names one preset question by id; any other input is refused,
// so no visitor text ever reaches the model. See services/ai/home-demo for the other guards.
const demoBody = z.object({ questionId: z.enum(DEMO_QUESTION_IDS) }).strict();

router.post("/ai-demo", async (req: Request, res: Response) => {
  const parsed = demoBody.safeParse(req.body);
  if (!parsed.success) throw new BadRequestError("Pick one of the example questions.");
  res.setHeader("Cache-Control", "no-store");
  ok(res, await answerDemoQuestion(parsed.data.questionId));
});

function reviewDigestActionHtml(input: { title: string; message: string; highlightsUrl: string; settingsUrl: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(input.title)} — Edorax</title>
</head>
<body style="margin:0;padding:40px 16px;background:#f6f7fb;color:#0a0f2c;font-family:Arial,Helvetica,sans-serif;">
  <main style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #dce0f2;padding:32px;border-radius:12px;">
    <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;">${escapeHtml(input.title)}</h1>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#46507a;">${escapeHtml(input.message)}</p>
    <p style="margin:0;font-size:14px;">
      <a href="${escapeHtml(input.highlightsUrl)}" style="display:inline-block;padding:10px 18px;background:#2434e0;color:#fff;text-decoration:none;font-weight:bold;border-radius:8px;">Open notes in Edorax</a>
      <a href="${escapeHtml(input.settingsUrl)}" style="margin-left:14px;color:#2434e0;">Review email settings</a>
    </p>
  </main>
</body>
</html>`;
}

router.get("/review-digest/action", async (req: Request, res: Response) => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  const result = await applyReviewDigestAction(token);
  const base = appBaseUrl().replace(/\/$/, "");
  res
    .status(result.ok ? 200 : 400)
    .type("html")
    .send(
      reviewDigestActionHtml({
        title: result.title,
        message: result.message,
        highlightsUrl: `${base}/highlights`,
        settingsUrl: `${base}/settings/profile#review-emails`,
      }),
    );
});

router.post("/review-digest/action", async (req: Request, res: Response) => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  const result = await applyReviewDigestAction(token);
  if (!result.ok) {
    res.status(400).json({ success: false, message: result.message });
    return;
  }
  ok(res, { ok: true, action: result.action });
});

export default router;
