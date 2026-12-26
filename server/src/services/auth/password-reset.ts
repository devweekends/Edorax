import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../../db/prisma.js";
import { isProduction } from "../../config/env.js";
import { BadRequestError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { appBaseUrl, sendEmail } from "../email/send.js";
import { hashPassword } from "./password.js";

// Password recovery. Only the token's hash is stored, it lives for 30 minutes and works once.
// MFA stays on: after a reset, signing in still asks for the authenticator or a backup code.

const TTL_MS = 30 * 60 * 1000;
const PREFIX = "password-reset:";
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Behaves the same for unknown accounts so it cannot be used to find who has one. */
export async function requestPasswordReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.suspendedAt) return;

  const token = randomBytes(32).toString("base64url");
  const identifier = `${PREFIX}${user.email}`;
  await prisma.verificationToken.deleteMany({ where: { identifier } });
  await prisma.verificationToken.create({
    data: { identifier, token: hash(token), expires: new Date(Date.now() + TTL_MS) },
  });

  const url = `${appBaseUrl()}/reset-password?token=${token}`;
  const result = await sendEmail({
    to: user.email,
    subject: "Reset your Edorax password",
    html: `<p><a href="${url}">Choose a new password</a></p><p>This link works once, for 30 minutes. If you did not ask for it, ignore this email.</p>`,
    text: `Choose a new Edorax password: ${url}\n\nThis link works once, for 30 minutes.`,
  });
  if (!result.sent && !isProduction) logger.info({ url }, "[auth] password reset link (email delivery disabled)");
}

/** Sets the new password, then signs out every session and forgets trusted devices. */
export async function resetPassword(token: string, newPassword: string) {
  const invalid = () => new BadRequestError("This reset link is invalid or has expired.", "RESET_TOKEN_INVALID");
  const tokenHash = hash(token);

  await prisma.$transaction(async (tx) => {
    const row = await tx.verificationToken.findUnique({ where: { token: tokenHash } });
    if (!row || !row.identifier.startsWith(PREFIX) || row.expires <= new Date()) throw invalid();
    // The conditional delete makes concurrent uses of one link single-use.
    const { count } = await tx.verificationToken.deleteMany({ where: { token: tokenHash } });
    if (count !== 1) throw invalid();

    const user = await tx.user.findUnique({ where: { email: row.identifier.slice(PREFIX.length) } });
    if (!user || user.suspendedAt) throw invalid();
    await tx.user.update({
      where: { id: user.id },
      // Receiving the link proves the address.
      data: { passwordHash: hashPassword(newPassword), emailVerified: user.emailVerified ?? new Date() },
    });
    await tx.session.deleteMany({ where: { userId: user.id } });
    await tx.trustedDevice.deleteMany({ where: { userId: user.id } });
    await tx.verificationToken.deleteMany({ where: { identifier: `magic-link:${user.email}` } });
  });
}
