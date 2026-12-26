import { Router } from "express";
import * as auth from "../../controllers/auth.js";
import * as accountSecurity from "../../controllers/account-security.js";
import { authenticate, optionalAuth } from "../../middlewares/authenticate.js";
import { userRateLimit } from "../../middlewares/rate-limit.js";
import { validateBody, validateQuery } from "../../middlewares/validate.js";
import { requireVerified } from "../../middlewares/require-verified.js";
import * as desktop from "../../controllers/desktop-auth.js";
import { z } from "zod";
import { authEmailSchema } from "../../shared/lib/auth-validation.js";
import {
  changePasswordBody,
  mfaCodeBody,
  accountSetupBody,
  confirmEmailQuery,
  devLoginQuery,
  loginBody,
  magicLinkBody,
  magicLinkVerifyQuery,
  resendVerificationBody,
  signupBody,
} from "../../validations/auth.js";

const router = Router();
const proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
router.post("/desktop/authorize", authenticate, requireVerified,
  userRateLimit({ scope: "desktop-authorize", max: 10 }),
  validateBody(z.object({ challenge: proof })), desktop.authorize);
router.post("/desktop/exchange", userRateLimit({ scope: "desktop-exchange", max: 20 }),
  validateBody(z.object({ code: proof, verifier: proof })), desktop.exchange);

// Credential endpoints are limited per client IP (there is no user yet).
const emailFromBody = (req: { body: { email?: string } }) => req.body?.email ?? "";

router.post("/signup", userRateLimit({ scope: "signup", max: 5, windowMs: 10 * 60_000 }), validateBody(signupBody), auth.signup);
router.post(
  "/login",
  validateBody(loginBody),
  userRateLimit({ scope: "login", max: 10, keyFrom: emailFromBody, message: "Too many sign-in attempts. Try again in a minute." }),
  auth.login
);
router.post("/logout", optionalAuth, auth.logout);
router.get("/me", authenticate, auth.me);
router.patch("/password", authenticate, userRateLimit({ scope: "change-password", max: 10, windowMs: 15 * 60_000 }), validateBody(changePasswordBody), auth.updatePassword);
router.patch("/account-setup", authenticate, userRateLimit({ scope: "account-setup", max: 5, windowMs: 15 * 60_000 }), validateBody(accountSetupBody), auth.completeAccountSetup);

const sessionLimiter = userRateLimit({ scope: "account-sessions", max: 20, windowMs: 15 * 60_000 });
router.get("/sessions", authenticate, accountSecurity.listSessions);
router.delete("/sessions", authenticate, sessionLimiter, accountSecurity.revokeOtherSessions);
router.delete("/sessions/:id", authenticate, sessionLimiter, accountSecurity.revokeSession);

router.get("/devices", authenticate, requireVerified, accountSecurity.listDevices);
router.post("/devices", authenticate, requireVerified,
  userRateLimit({ scope: "trust-device", max: 10, windowMs: 15 * 60_000 }),
  validateBody(z.object({ password: z.string().max(128).optional(), code: z.string().trim().max(40).optional() })),
  accountSecurity.trustDevice);
router.delete("/devices/:id", authenticate, requireVerified, sessionLimiter, accountSecurity.removeDevice);

// Keyed by email and token, not IP: server actions all reach the API from the web server's address.
router.post("/password-reset",
  validateBody(z.object({ email: authEmailSchema })),
  userRateLimit({ scope: "password-reset", max: 5, windowMs: 15 * 60_000, keyFrom: emailFromBody }),
  accountSecurity.requestPasswordReset);
router.post("/password-reset/confirm",
  validateBody(z.object({ token: proof, newPassword: z.string().min(8, "Password must be at least 8 characters").max(128) })),
  userRateLimit({ scope: "password-reset-confirm", max: 10, windowMs: 15 * 60_000, keyFrom: (req: { body: { token?: string } }) => req.body?.token ?? "" }),
  accountSecurity.confirmPasswordReset);

const mfaLimiter = userRateLimit({ scope: "account-mfa", max: 10, windowMs: 15 * 60_000 });
router.get("/mfa", authenticate, requireVerified, accountSecurity.getMfaStatus);
router.post("/mfa/enroll", authenticate, requireVerified, mfaLimiter, accountSecurity.beginMfaEnrollment);
router.post("/mfa/activate", authenticate, requireVerified, mfaLimiter, validateBody(mfaCodeBody), accountSecurity.activateMfa);
router.post("/mfa/recovery-codes", authenticate, requireVerified, mfaLimiter, validateBody(mfaCodeBody), accountSecurity.regenerateMfaRecoveryCodes);
router.post("/mfa/disable", authenticate, requireVerified, mfaLimiter, validateBody(mfaCodeBody), accountSecurity.disableMfa);

router.post("/resend-verification", optionalAuth, userRateLimit({ scope: "resend", max: 5 }), validateBody(resendVerificationBody), auth.resend);

router.post("/magic-link", userRateLimit({ scope: "magic-link", max: 5 }), validateBody(magicLinkBody), auth.requestMagicLink);
router.get("/magic-link/verify", validateQuery(magicLinkVerifyQuery), auth.verifyMagicLink);

router.get("/providers", auth.providers);
router.get("/google", userRateLimit({ scope: "google", max: 20 }), auth.startGoogle);
router.get("/google/callback", userRateLimit({ scope: "google-callback", max: 20 }), auth.finishGoogle);

router.get("/confirm-email", validateQuery(confirmEmailQuery), auth.confirmEmail);
router.get("/dev-login", validateQuery(devLoginQuery), auth.devLogin);

export default router;
