import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";
import Link from "next/link";
import { AuthCard, AuthPageShell } from "@/components/auth/auth-page-shell";
import { AuthCourse } from "@/components/auth/auth-course";
import { LoginCardTabs } from "@/components/auth/login-card-tabs";
import { GoogleSignIn } from "@/components/auth/google-sign-in";
import { SsoSignIn } from "@/components/auth/sso-sign-in";
import { loadAuthProviders } from "@/lib/auth-providers-server";
import { TestAccountPicker } from "@/components/auth/test-account-picker";
import { devTestAccounts } from "@/server/auth/dev-test-accounts";
import { safeRedirectTo } from "@/shared/lib/safe-redirect";
import { loginErrorMessage } from "@/lib/auth-errors";
import { getSessionUser } from "@/server/auth/guards";
import { homeRouteForRole } from "@/server/auth/access-rules";
import { redirect } from "next/navigation";

// Account and checkout pages stay out of search results (and so out of the sitelinks).
export const metadata: Metadata = { title: "Sign in", robots: NOINDEX };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    redirectTo?: string;
    error?: string;
    verified?: string;
    email?: string;
  }>;
}) {
  const params = await searchParams;
  const redirectTo = safeRedirectTo(params.redirectTo);
  const user = await getSessionUser();
  if (user) {
    if (user.role !== "ADMIN" && !user.emailVerified) redirect("/verify-email");
    redirect(redirectTo ?? homeRouteForRole(user.role));
  }
  const errorMessage = loginErrorMessage(params.error);
  const verifiedBanner =
    params.verified === "1"
      ? `Email verified${params.email ? ` for ${params.email}` : ""}. Sign in to continue.`
      : null;
  const testAccounts = devTestAccounts();
  const providers = await loadAuthProviders();

  return (
    <AuthPageShell>
      <AuthCard
        title="Sign in"
        description={providers.google ? "Use Google, your email and password, or get a link by email." : "Use your email and password, or get a link by email."}
        mood="wave"
        line="Welcome back."
      >
        {verifiedBanner ? (
          <p className="mb-4 border-2 border-ok bg-ok-soft px-3.5 py-3 text-[15px] text-ok">
            {verifiedBanner}
          </p>
        ) : null}
        {errorMessage ? (
          <p className="mb-4 border-2 border-destructive bg-card px-3.5 py-3 text-[15px] text-destructive">
            {errorMessage}
          </p>
        ) : null}

        <AuthCourse redirectTo={redirectTo} action="login" />
        {providers.google ? <GoogleSignIn redirectTo={redirectTo} /> : null}
        <SsoSignIn redirectTo={redirectTo} />
        <LoginCardTabs
          redirectTo={redirectTo}
          defaultEmail={params.email}
          switchToSignup={
            <>
              No account?{" "}
              <Link
                href={redirectTo ? `/signup?redirectTo=${encodeURIComponent(redirectTo)}` : "/signup"}
                className="font-bold text-primary underline underline-offset-4"
              >
                Sign up
              </Link>
            </>
          }
        />
      </AuthCard>
      {testAccounts ? (
        <TestAccountPicker testAccounts={testAccounts} redirectTo={redirectTo} />
      ) : null}
    </AuthPageShell>
  );
}
