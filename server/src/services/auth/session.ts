import { randomBytes } from "node:crypto";
import { SESSION_COOKIE_NAME, AUTH_ERROR_CODES, type SessionUser as SessionUserWire } from "../../shared/api/auth.js";
import { prisma } from "../../db/prisma.js";
import { ForbiddenError, NotFoundError } from "../../utils/errors.js";
import type { SessionUser } from "../../types/auth.js";
import { findTrustedDevice, sendNewSignInAlert } from "./devices.js";

// Sessions are opaque tokens in the `Session` table — the same rows Auth.js
// wrote, so cookies issued before the API owned login keep working. Desktop and
// third-party clients send the token as a Bearer header instead.

export const SESSION_COOKIE = SESSION_COOKIE_NAME;
export const SECURE_SESSION_COOKIE = `__Secure-${SESSION_COOKIE_NAME}`;
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function toSessionUser(user: {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  role: SessionUser["role"];
  emailVerified: Date | null;
  passwordHash: string | null;
  testerEnabled?: boolean;
}): SessionUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    role: user.role,
    emailVerified: user.emailVerified,
    hasPassword: user.passwordHash !== null,
    testerEnabled: Boolean(user.testerEnabled),
  };
}

/** JSON shape sent to clients. */
export function serializeSessionUser(user: SessionUser): SessionUserWire {
  return {
    ...user,
    emailVerified: user.emailVerified?.toISOString() ?? null,
    hasPassword: user.hasPassword ?? false,
    loginSessionId: user.loginSessionId ?? "",
  };
}

/** A session token resolved to its user, with the account's suspension state. */
export type SessionState = { user: SessionUser; suspended: boolean };

/** Resolves a session token to its account, or null when unknown or expired. A
 * suspended account resolves here too (marked `suspended`) so the caller can
 * explain *why* access is refused instead of silently treating it as signed out.
 */
export async function findSessionState(sessionToken: string, userAgent?: string, deviceToken?: string): Promise<SessionState | null> {
  const session = await prisma.session.findUnique({
    where: { sessionToken },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expires <= new Date()) {
    await prisma.session.delete({ where: { sessionToken } }).catch(() => undefined);
    return null;
  }
  await touchSession(session, userAgent, deviceToken);
  return {
    user: { ...toSessionUser(session.user), loginSessionId: session.id },
    suspended: session.user.suspendedAt !== null,
  };
}

/** Blocks minting a new session for a suspended account. */
export function assertNotSuspended(user: { suspendedAt: Date | null }): void {
  if (user.suspendedAt) {
    throw new ForbiddenError("This account has been suspended. Contact a platform admin.", AUTH_ERROR_CODES.ACCOUNT_SUSPENDED);
  }
}

export async function createSession(userId: string, sessionToken = randomBytes(32).toString("hex")) {
  const expires = new Date(Date.now() + SESSION_MAX_AGE_MS);
  const session = await prisma.session.create({ data: { sessionToken, userId, expires } });
  return { sessionToken, expires, loginSessionId: session.id };
}

export async function deleteSession(sessionToken: string) {
  await prisma.session.deleteMany({ where: { sessionToken } });
}

const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

/** Records device and activity details, and alerts the owner about an untrusted sign-in. */
async function touchSession(
  session: {
    id: string;
    userId: string;
    userAgent: string | null;
    lastActiveAt: Date;
    deviceId: string | null;
    loginAlertSentAt: Date | null;
    user: { email: string };
  },
  userAgent?: string,
  deviceToken?: string,
) {
  // Only browser-style agents: server-side and script clients would overwrite the device with "node".
  const agent = userAgent?.startsWith("Mozilla/") ? userAgent.slice(0, 300) : undefined;
  const newAgent = agent !== undefined && agent !== session.userAgent;

  let deviceId = session.deviceId;
  if (!deviceId && deviceToken) {
    const device = await findTrustedDevice(session.userId, deviceToken);
    if (device) {
      deviceId = device.id;
      await prisma.session.updateMany({ where: { id: session.id }, data: { deviceId } });
      await prisma.trustedDevice.updateMany({ where: { id: deviceId }, data: { lastUsedAt: new Date() } });
    }
  }

  if (agent && !session.loginAlertSentAt) {
    // The conditional update lets only one of several parallel requests send the email.
    const { count } = await prisma.session.updateMany({
      where: { id: session.id, loginAlertSentAt: null },
      data: { loginAlertSentAt: new Date() },
    });
    if (count && !deviceId) void sendNewSignInAlert(session.user.email, agent);
  }

  if (!newAgent && Date.now() - session.lastActiveAt.getTime() < TOUCH_INTERVAL_MS) return;
  await prisma.session.updateMany({
    where: { id: session.id },
    data: { lastActiveAt: new Date(), ...(newAgent ? { userAgent: agent } : {}) },
  });
}

/** The user's live sessions. Tokens are never selected, so they cannot leak to the client. */
export async function listSessions(userId: string, currentSessionId: string) {
  const sessions = await prisma.session.findMany({
    where: { userId, expires: { gt: new Date() } },
    select: { id: true, userAgent: true, createdAt: true, lastActiveAt: true, deviceId: true },
    orderBy: { lastActiveAt: "desc" },
  });
  return sessions.map(({ deviceId, ...session }) => ({
    ...session,
    trusted: deviceId !== null,
    current: session.id === currentSessionId,
  }));
}

/** Signs out one other device. Scoped to the owner, so another user's session id is a 404. */
export async function revokeSession(userId: string, sessionId: string, currentSessionId: string) {
  if (sessionId === currentSessionId) throw new ForbiddenError("Use sign out to end this session.");
  const { count } = await prisma.session.deleteMany({ where: { id: sessionId, userId } });
  if (!count) throw new NotFoundError("Session not found");
}

export async function revokeOtherSessions(userId: string, currentSessionId: string) {
  await prisma.session.deleteMany({ where: { userId, id: { not: currentSessionId } } });
}
