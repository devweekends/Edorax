import type { Metadata } from "next";
import { AuthCard, AuthPageShell } from "@/components/auth/auth-page-shell";
import { ResetPasswordForm } from "@/components/auth/password-reset-forms";

// The token is in the URL, so never send this page's address on as a referrer.
export const metadata: Metadata = { title: "Reset password", referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthPageShell>
      <AuthCard title="Choose a new password" description="This signs out all your devices." mood="wave" line="Almost there.">
        <ResetPasswordForm token={token ?? ""} />
      </AuthCard>
    </AuthPageShell>
  );
}
