import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env, isProduction } from "../../config/env.js";
import { logger } from "../../utils/logger.js";

export type ReviewDigestTokenAction = "unsubscribe" | "discard" | "sooner";

export type ReviewDigestTokenClaims = {
  uid: string;
  act: ReviewDigestTokenAction;
  key?: string;
  exp: number;
};

const TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const signingSecret = env.REALTIME_TOKEN_SECRET ?? env.CRON_SECRET ?? randomBytes(32).toString("hex");

if (!env.REALTIME_TOKEN_SECRET && !env.CRON_SECRET && isProduction) {
  logger.warn("[review-digest] REALTIME_TOKEN_SECRET/CRON_SECRET unset; email action links only verify on this process");
}

function sign(payload: string): string {
  return createHmac("sha256", signingSecret).update(payload).digest("base64url");
}

export function signReviewDigestToken(
  input: Omit<ReviewDigestTokenClaims, "exp">,
  now = Date.now(),
  ttlMs = TOKEN_TTL_MS,
): string {
  const claims: ReviewDigestTokenClaims = {
    uid: input.uid,
    act: input.act,
    ...(input.key ? { key: input.key } : {}),
    exp: now + ttlMs,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyReviewDigestToken(token: string, now = Date.now()): ReviewDigestTokenClaims | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<ReviewDigestTokenClaims>;
    if (typeof parsed.uid !== "string" || !parsed.uid) return null;
    if (parsed.act !== "unsubscribe" && parsed.act !== "discard" && parsed.act !== "sooner") return null;
    if (typeof parsed.exp !== "number" || parsed.exp <= now) return null;
    if (parsed.act !== "unsubscribe" && (typeof parsed.key !== "string" || !parsed.key)) return null;
    return {
      uid: parsed.uid,
      act: parsed.act,
      ...(parsed.key ? { key: parsed.key } : {}),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}
