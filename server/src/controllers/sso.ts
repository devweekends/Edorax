import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { isProduction } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { authorizeUrl, exchangeCode, readIdToken, SsoError, type SsoFlow } from "../services/auth/sso-oidc.js";
import * as sso from "../services/auth/sso.js";
import { issueScimToken } from "../services/auth/scim.js";
import { safeRedirectTo } from "../shared/lib/safe-redirect.js";
import { logger } from "../utils/logger.js";
import { ok } from "../utils/responses.js";
import { setSessionCookie } from "../utils/session-cookie.js";

const COOKIE = "edorax_sso";
const COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax" as const, secure: isProduction, path: "/api/v1/auth/sso" };
const random = () => randomBytes(32).toString("base64url");

const orgId = (req: Request) => req.params.organizationId as string;

export async function show(req: Request, res: Response) {
  ok(res, await sso.getConnection(req.user!, orgId(req)));
}
export async function save(req: Request, res: Response) {
  ok(res, await sso.saveConnection(req.user!, orgId(req), req.body));
}
export async function verifyDomain(req: Request, res: Response) {
  ok(res, await sso.verifyDomain(req.user!, orgId(req)));
}
export async function setEnabled(req: Request, res: Response) {
  ok(res, await sso.setEnabled(req.user!, orgId(req), (req.body as { enabled: boolean }).enabled));
}

export async function setRequired(req: Request, res: Response) {
  ok(res, await sso.setRequired(req.user!, orgId(req), (req.body as { required: boolean }).required));
}

export async function scimToken(req: Request, res: Response) {
  ok(res, await issueScimToken(req.user!, orgId(req)));
}

// GET /api/v1/auth/sso?email= — the email's domain picks the organization's provider.
export async function start(req: Request, res: Response) {
  const { email, redirectTo } = req.query as { email?: string; redirectTo?: string };
  const domain = typeof email === "string" ? email.trim().toLowerCase().split("@")[1] : undefined;
  const connection = domain ? await sso.findConnection({ domain }) : null;
  if (!connection) return res.redirect("/login?error=sso-unavailable");

  const flow: SsoFlow = { connectionId: connection.id, state: random(), verifier: random(), nonce: random(), redirectTo: safeRedirectTo(redirectTo) ?? undefined };
  res.cookie(COOKIE, Buffer.from(JSON.stringify(flow)).toString("base64url"), { ...COOKIE_OPTIONS, maxAge: 10 * 60_000 });
  res.redirect(authorizeUrl(sso.oidcConfig(connection), flow));
}

function readFlow(raw: string | undefined): SsoFlow | null {
  try {
    const flow = JSON.parse(Buffer.from(raw ?? "", "base64url").toString("utf8")) as SsoFlow;
    return [flow.connectionId, flow.state, flow.verifier, flow.nonce].every((value) => typeof value === "string" && value) ? flow : null;
  } catch {
    return null;
  }
}

// GET /api/v1/auth/sso/callback
export async function callback(req: Request, res: Response) {
  const flow = readFlow((req.cookies as Record<string, string> | undefined)?.[COOKIE]);
  res.clearCookie(COOKIE, COOKIE_OPTIONS);
  const { code, state, error } = req.query as { code?: string; state?: string; error?: string };
  if (error) return res.redirect("/login?error=sso-denied");
  if (!flow || typeof code !== "string" || state !== flow.state) return res.redirect("/login?error=sso-invalid");

  // Looked up again, so a connection turned off mid-flow cannot sign anyone in.
  const connection = await sso.findConnection({ id: flow.connectionId });
  if (!connection) return res.redirect("/login?error=sso-unavailable");

  let result: Awaited<ReturnType<typeof sso.signInWithSso>>;
  try {
    const config = sso.oidcConfig(connection);
    const profile = readIdToken(await exchangeCode(config, code, flow.verifier), config, flow.nonce);
    result = await sso.signInWithSso(connection, profile, flow.redirectTo);
  } catch (caught) {
    if (!(caught instanceof SsoError)) throw caught;
    logger.warn({ message: caught.message, connectionId: connection.id }, "[auth] sso sign-in failed");
    await prisma.ssoConnection.update({ where: { id: connection.id }, data: { lastError: caught.message } });
    return res.redirect("/login?error=sso-failed");
  }
  if (!result.ok) return res.redirect(`/login?error=sso-${result.reason}`);
  setSessionCookie(res, result.session.sessionToken, result.session.expires);
  res.redirect(result.redirectTo);
}
