import type { Request, Response } from "express";
import { noContent, ok } from "../utils/responses.js";
import * as shellLabs from "../services/shell-labs.service.js";
import * as hostedLabs from "../services/shell-labs-hosted.js";
import * as codespaces from "../services/shell-labs-codespaces.js";
import type { CodespaceAuthorizeBody, CodespaceExchangeBody, CodespaceReportBody, HostedCheckBody, HostedTerminalBody } from "../validations/shell-labs.js";
import { env } from "../config/env.js";
import { UnauthorizedError } from "../utils/errors.js";

// GET /api/v1/shell-labs/public — the catalogue for the website: no sign-in, no checks or solutions
export async function listPublic(_req: Request, res: Response) {
  res.set("Cache-Control", "public, max-age=60");
  ok(res, { labs: await hostedLabs.listPublicShellLabsWithHosting() });
}

// GET /api/v1/shell-labs/version — cheap check the desktop app runs before downloading
export async function version(_req: Request, res: Response) {
  ok(res, await shellLabs.shellLabsSummary());
}

// GET /api/v1/shell-labs — every active lab in order, checks and solutions included
export async function list(_req: Request, res: Response) {
  ok(res, await shellLabs.shellLabsWithVersion());
}

// GET /api/v1/shell-labs/browser/:slug — one whole lab for the website, which runs it in the browser
export async function browserLab(req: Request, res: Response) {
  ok(res, { lab: await shellLabs.browserShellLab(String(req.params.slug)) });
}

// GET /api/v1/shell-labs/progress — the steps this learner has passed, per lab
export async function progress(req: Request, res: Response) {
  ok(res, { progress: await shellLabs.shellLabProgress(req.user!.id) });
}

// PUT /api/v1/shell-labs/progress/:slug — replace the passed steps of one lab
export async function saveProgress(req: Request, res: Response) {
  const slug = String(req.params.slug);
  const steps = await shellLabs.saveShellLabProgress(req.user!.id, slug, (req.body as { steps?: unknown } | undefined)?.steps);
  ok(res, { slug, steps });
}

// ---- Hosted labs: the lab runs on Community Cloud's lab machines; checks run on this server ----

// GET /api/v1/shell-labs/hosted/labs/:slug — one hosted lab for the lab page, without check scripts or solutions
export async function hostedLab(req: Request, res: Response) {
  ok(res, { lab: await hostedLabs.hostedShellLab(String(req.params.slug)) });
}

// POST /api/v1/shell-labs/hosted/labs/:slug/start — start the learner's session of a lab, or answer the live one
export async function startHosted(req: Request, res: Response) {
  ok(res, await hostedLabs.startHostedLab(req.user!.id, String(req.params.slug)));
}

// GET /api/v1/shell-labs/hosted/sessions/:id — how far the session is
export async function hostedStatus(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  ok(res, await hostedLabs.hostedLabStatus(req.user!.id, String(req.params.id)));
}

// POST /api/v1/shell-labs/hosted/sessions/:id/check — run steps' checks on the lab machines; passed steps are saved
export async function checkHosted(req: Request, res: Response) {
  const { stepIds, mistakes } = req.body as HostedCheckBody;
  ok(res, await hostedLabs.checkHostedLab(req.user!.id, String(req.params.id), stepIds, mistakes));
}

// POST /api/v1/shell-labs/hosted/sessions/:id/terminal — a single-use terminal address for this browser
export async function hostedTerminal(req: Request, res: Response) {
  const { cols, rows } = req.body as HostedTerminalBody;
  ok(res, await hostedLabs.hostedLabTerminal(req.user!.id, String(req.params.id), { cols, rows }));
}

// DELETE /api/v1/shell-labs/hosted/sessions/:id — end the session; the next start gives fresh machines
export async function stopHosted(req: Request, res: Response) {
  await hostedLabs.stopHostedLab(req.user!.id, String(req.params.id));
  noContent(res);
}

// ---- Codespace labs: the learner runs the lab in their own GitHub Codespace ----

// GET /api/v1/shell-labs/codespaces/labs/:slug — the lab for the page (no check scripts or solutions) and its template repository
export async function codespaceLab(req: Request, res: Response) {
  ok(res, await codespaces.codespaceLab(String(req.params.slug)));
}

// POST /api/v1/shell-labs/codespaces/authorize — signed in: a one-time code to paste into the Codespace
export async function codespaceAuthorize(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const { challenge, lab } = req.body as CodespaceAuthorizeBody;
  ok(res, await codespaces.authorizeCodespace(req.user!.id, challenge, lab));
}

// POST /api/v1/shell-labs/codespaces/exchange — from the Codespace, no sign-in: swap the code for a report-only token
export async function codespaceExchange(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const { code, verifier } = req.body as CodespaceExchangeBody;
  ok(res, await codespaces.exchangeCodespace(code, verifier));
}

// POST /api/v1/shell-labs/codespaces/report — from the Codespace, with its report token: add passed steps
export async function codespaceReport(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) throw new UnauthorizedError("This Codespace is not connected. Run lab connect.");
  ok(res, await codespaces.reportCodespaceSteps(header.slice("Bearer ".length).trim(), (req.body as CodespaceReportBody).steps));
}

// GET /api/v1/shell-labs/codespaces/labs/:slug/grade?repo=owner/name — the result of the learner's GitHub Actions run
export async function codespaceGrade(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  ok(res, await codespaces.codespaceGrade(String(req.params.slug), String(req.query.repo ?? ""), { token: env.GITHUB_TOKEN }));
}
