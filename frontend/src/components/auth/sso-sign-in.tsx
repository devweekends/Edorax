import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Company sign-in. A plain GET form, so the API can answer with a redirect to the identity provider. */
export function SsoSignIn({ redirectTo }: { redirectTo?: string | null }) {
  return (
    <details className="mb-6">
      <summary className="cursor-pointer text-sm font-bold text-primary">Sign in with your company account (SSO)</summary>
      <form action="/api/v1/auth/sso" method="get" className="mt-3 flex gap-2">
        <Input type="email" name="email" required placeholder="you@company.com" aria-label="Work email" autoComplete="email" />
        {redirectTo ? <input type="hidden" name="redirectTo" value={redirectTo} /> : null}
        <Button type="submit" variant="outline">Continue</Button>
      </form>
    </details>
  );
}
