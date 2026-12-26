import { createHash, randomBytes, randomInt } from "node:crypto";
import { prisma } from "../../db/prisma.js";
import { BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { appBaseUrl, emailConfigured, sendEmail } from "../email/send.js";
import { assertMfaCode } from "./mfa.js";
import { verifyPassword } from "./password.js";

export const DEVICE_COOKIE = "edorax_device";
export const DEVICE_HEADER = "x-device-token";

const hashDeviceToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function findTrustedDevice(userId: string, deviceToken: string) {
  return prisma.trustedDevice.findUnique({
    where: { userId_tokenHash: { userId, tokenHash: hashDeviceToken(deviceToken) } },
  });
}

/**
 * Marks the current session's device as trusted. A session alone is not enough:
 * the person must prove the account again, so a stolen session cannot do this.
 */
export async function trustDevice(
  userId: string,
  sessionId: string,
  input: { password?: string; code?: string; deviceToken?: string },
) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.totpEnabledAt) {
    await assertMfaCode(user, input.code);
  } else if (!verifyPassword(input.password ?? "", user.passwordHash)) {
    throw new BadRequestError("Enter your current password. If you have none, set one first.", "INVALID_PASSWORD");
  }

  const session = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  // Reuse the browser's token so another account trusting this browser keeps working.
  const deviceToken = input.deviceToken ?? randomBytes(32).toString("base64url");
  const tokenHash = hashDeviceToken(deviceToken);
  const device = await prisma.trustedDevice.upsert({
    where: { userId_tokenHash: { userId, tokenHash } },
    create: { userId, tokenHash, userAgent: session.userAgent },
    update: { userAgent: session.userAgent, lastUsedAt: new Date() },
  });
  await prisma.session.update({ where: { id: sessionId }, data: { deviceId: device.id } });
  return { deviceToken };
}

export async function listDevices(userId: string) {
  return prisma.trustedDevice.findMany({
    where: { userId },
    select: { id: true, userAgent: true, createdAt: true, lastUsedAt: true },
    orderBy: { lastUsedAt: "desc" },
  });
}

/** Removes trust and signs that device out. The session making the request stays signed in. */
export async function removeDevice(userId: string, deviceId: string, currentSessionId: string) {
  const device = await prisma.trustedDevice.findFirst({ where: { id: deviceId, userId } });
  if (!device) throw new NotFoundError("Device not found");
  await prisma.$transaction([
    prisma.session.deleteMany({ where: { userId, deviceId, id: { not: currentSessionId } } }),
    prisma.trustedDevice.delete({ where: { id: deviceId } }),
  ]);
}

const DEVICE_CODE_TTL_MS = 10 * 60 * 1000;

/**
 * Password sign-in from an unknown device also needs an emailed code. Applies to accounts that
 * have trusted a device and have no authenticator. Skipped without email delivery, so nobody is locked out.
 */
export async function assertDeviceVerified(
  user: { id: string; email: string; totpEnabledAt: Date | null },
  deviceToken?: string,
  code?: string,
) {
  if (user.totpEnabledAt || !emailConfigured()) return;
  if (!(await prisma.trustedDevice.count({ where: { userId: user.id } }))) return;
  if (deviceToken && (await findTrustedDevice(user.id, deviceToken))) return;

  const identifier = `device-code:${user.id}`;
  const hashCode = (value: string) => hashDeviceToken(`${user.id}:${value}`);
  if (code) {
    const { count } = await prisma.verificationToken.deleteMany({
      where: { identifier, token: hashCode(code), expires: { gt: new Date() } },
    });
    if (count === 1) return;
    throw new UnauthorizedError("That email code is not valid or has expired.", "DEVICE_CODE_INVALID");
  }

  const fresh = String(randomInt(1_000_000)).padStart(6, "0");
  await prisma.verificationToken.deleteMany({ where: { identifier } });
  await prisma.verificationToken.create({
    data: { identifier, token: hashCode(fresh), expires: new Date(Date.now() + DEVICE_CODE_TTL_MS) },
  });
  const result = await sendEmail({
    to: user.email,
    subject: "Your Edorax sign-in code",
    html: `<p>Your sign-in code is <strong>${fresh}</strong>. It works once, for 10 minutes.</p><p>If you did not try to sign in, reset your password.</p>`,
    text: `Your Edorax sign-in code is ${fresh}. It works once, for 10 minutes. If you did not try to sign in, reset your password.`,
  });
  if (!result.sent) throw new ForbiddenError("We couldn't email your sign-in code. Try again shortly.", "DEVICE_CODE_REQUIRED");
  throw new ForbiddenError("This is a new device. Enter the code we emailed you.", "DEVICE_CODE_REQUIRED");
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** Tells the account owner about a sign-in from a browser they have not trusted. */
export async function sendNewSignInAlert(email: string, userAgent: string) {
  const url = `${appBaseUrl()}/settings/profile#security`;
  await sendEmail({
    to: email,
    subject: "New sign-in to your Edorax account",
    html: `<p>Your account was signed in from a device you have not trusted.</p><p>${escapeHtml(userAgent)}</p><p>If this was not you, <a href="${url}">sign that device out</a> and reset your password.</p>`,
    text: `Your Edorax account was signed in from a device you have not trusted:\n${userAgent}\n\nIf this was not you, sign that device out and reset your password: ${url}`,
  }).catch((error) => logger.error({ error }, "[auth] sign-in alert failed"));
}
