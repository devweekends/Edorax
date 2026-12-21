"use client";

import { useActionState, useState } from "react";
import { signInAsTestAccountAction } from "@/server/actions/sign-in-credentials";
import type { AuthFormState } from "@/lib/auth-form-state";
import type { DevTestAccounts } from "@/server/auth/dev-test-accounts";

const initial: AuthFormState = { fieldErrors: {}, formError: null };

/** Dev-only list of seeded users; each button signs in as that user. The login page only renders it outside production. */
export function TestAccountPicker({
  testAccounts,
  redirectTo,
}: {
  testAccounts: DevTestAccounts;
  redirectTo?: string | null;
}) {
  const [state, action, pending] = useActionState(signInAsTestAccountAction, initial);
  const [chosen, setChosen] = useState<string | null>(null);

  return (
    <section
      aria-labelledby="test-accounts-heading"
      className="w-full max-w-[420px] rounded-md border-2 border-dashed border-border bg-card px-5 py-4 text-card-foreground"
    >
      <h3 id="test-accounts-heading" className="text-sm font-semibold">
        Test accounts
      </h3>
      <p className="mt-0.5 text-[13px] text-muted-foreground">
        Development only. Password for all:{" "}
        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">{testAccounts.password}</code>
      </p>

      <div className="mt-3 space-y-4">
        <form action={action} className="flex flex-col gap-1.5">
          {redirectTo && <input type="hidden" name="redirectTo" value={redirectTo} />}
          {testAccounts.accounts.map((account) => (
            <button
              key={account.email}
              type="submit"
              name="email"
              value={account.email}
              aria-label={`${account.roleLabel}, ${account.email}`}
              disabled={pending}
              onClick={() => setChosen(`platform:${account.email}`)}
              className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-md border-2 border-border bg-background px-3 py-2 text-left text-sm outline-none transition-colors hover:border-foreground/30 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-70"
            >
              <span className="w-16 shrink-0 font-semibold">{account.roleLabel}</span>
              <span className="min-w-0 truncate text-muted-foreground">{account.email}</span>
              {pending && chosen === `platform:${account.email}` ? (
                <span
                  aria-hidden
                  className="ml-auto size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent"
                />
              ) : null}
            </button>
          ))}
        </form>

        {testAccounts.orgAccounts.length > 0 ? (
          <div className="border-t border-border pt-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Organization testers
            </h4>
            <div className="mt-2 flex flex-col gap-1.5">
              {testAccounts.orgAccounts.map((account) => {
                const key = `org:${account.roleLabel}`;
                return (
                  <form key={account.roleLabel} action={action}>
                    <input
                      type="hidden"
                      name="redirectTo"
                      value={redirectTo ?? account.redirectTo}
                    />
                    <button
                      type="submit"
                      name="email"
                      value={account.email}
                      aria-label={`${account.roleLabel}, ${account.email}`}
                      disabled={pending}
                      onClick={() => setChosen(key)}
                      className="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md border-2 border-[#2434E0]/25 bg-[#2434E0]/5 px-3 py-2 text-left text-sm outline-none transition-colors hover:border-[#2434E0] focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-70"
                    >
                      <span className="w-28 shrink-0 font-semibold text-[#2434E0] dark:text-[#93A4FF]">
                        {account.roleLabel}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {account.email}
                      </span>
                      {pending && chosen === key ? (
                        <span
                          aria-hidden
                          className="ml-auto size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent"
                        />
                      ) : null}
                    </button>
                  </form>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {state.formError ? (
        <p
          role="alert"
          className="mt-3 border-2 border-destructive bg-card px-3.5 py-3 text-[15px] text-destructive"
        >
          {state.formError}
        </p>
      ) : null}
    </section>
  );
}
