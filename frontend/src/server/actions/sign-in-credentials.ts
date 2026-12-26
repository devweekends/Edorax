"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { AuthSession } from "@/shared/api/auth";
import { loginSchema } from "@/shared/lib/auth-validation";
import { safeRedirectTo } from "@/shared/lib/safe-redirect";
import { isSeedTestEmail } from "@/shared/lib/seed-data";
import { SEED_DEV_PASSWORD } from "@/shared/lib/seed-test-users";
import { ApiError } from "@/lib/api-client";
import { serverApiFetch } from "@/lib/api-server";
import { loginErrorMessage } from "@/lib/auth-errors";
import { apiAuthErrors, zodAuthErrors, type AuthFormState } from "@/lib/auth-form-state";
import { setSessionCookie } from "@/server/auth/session-cookie";
import { testAccountsEnabled } from "@/server/auth/dev-test-accounts";
import { homeRouteForRole } from "@/server/auth/access-rules";

export type LoginState = AuthFormState;

export async function signInWithPasswordAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { fieldErrors: zodAuthErrors(parsed.error), formError: null };
  const code = String(formData.get("code") ?? "").trim() || undefined;
  return signInAndRedirect({ ...parsed.data, code }, formData);
}

/** Dev-only test-account picker: signs in as a seeded user through the same login call. */
export async function signInAsTestAccountAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "");
  if (!testAccountsEnabled() || !isSeedTestEmail(email)) {
    return { fieldErrors: {}, formError: "Test accounts are only available in development." };
  }
  return signInAndRedirect({ email, password: SEED_DEV_PASSWORD }, formData);
}

async function signInAndRedirect(credentials: { email: string; password: string; code?: string }, formData: FormData): Promise<LoginState> {
  const requestedRedirect = safeRedirectTo(String(formData.get("redirectTo") ?? ""));

  let session: AuthSession;
  // The API needs the trusted-device cookie to know whether to ask for an emailed code.
  const deviceToken = (await cookies()).get("edorax_device")?.value;
  try {
    session = await serverApiFetch<AuthSession>("/api/v1/auth/login", {
      method: "POST",
      json: credentials,
      token: null,
      headers: deviceToken ? { "X-Device-Token": deviceToken } : undefined,
    });
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "DEVICE_CODE_REQUIRED" || error.code === "DEVICE_CODE_INVALID") {
        return { fieldErrors: {}, formError: error.message, mfaRequired: true };
      }
      // MFA: keep the code field visible so the second attempt can include it.
      if (error.code === "MFA_REQUIRED" || error.code === "MFA_INVALID") {
        return { fieldErrors: {}, formError: loginErrorMessage(error.code), mfaRequired: true };
      }
      return {
        fieldErrors: apiAuthErrors(error.errors),
        formError: error.errors.length ? null : error.code === "API_UNAVAILABLE" ? error.message : loginErrorMessage(error.code) ?? error.message,
      };
    }
    throw error;
  }

  await setSessionCookie(session.session);
  // A direct sign-in should land on the workspace that exists for the account's
  // role. A deliberately supplied, local redirect still takes precedence.
  redirect(requestedRedirect ?? homeRouteForRole(session.user.role));
}
