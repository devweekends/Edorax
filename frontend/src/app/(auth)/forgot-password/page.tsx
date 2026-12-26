import type { Metadata } from "next";
import { AuthCard, AuthPageShell } from "@/components/auth/auth-page-shell";
import { ForgotPasswordForm } from "@/components/auth/password-reset-forms";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <AuthPageShell>
      <AuthCard title="Forgot your password?" description="We'll email you a reset link." mood="wave" line="Happens to everyone.">
        <ForgotPasswordForm />
      </AuthCard>
    </AuthPageShell>
  );
}
