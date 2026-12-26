"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  removeDeviceAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  trustDeviceAction,
  type SessionActionResult,
} from "@/server/actions/account-sessions";

export type AccountSession = {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastActiveAt: string;
  current: boolean;
  trusted: boolean;
};

export type TrustedDeviceInfo = {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
};

/** A readable "Browser on OS" label. Order matters: Edge and Opera also claim to be Chrome. */
function deviceName(userAgent: string | null) {
  if (!userAgent) return "Unknown device";
  const browser =
    [["Edg", "Edge"], ["OPR/", "Opera"], ["Electron", "Edorax desktop"], ["Firefox", "Firefox"], ["Chrome", "Chrome"], ["Safari", "Safari"]]
      .find(([key]) => userAgent.includes(key!))?.[1] ?? "Browser";
  const os =
    [["Android", "Android"], ["iPhone", "iPhone"], ["iPad", "iPad"], ["Windows", "Windows"], ["Mac OS", "macOS"], ["Linux", "Linux"]]
      .find(([key]) => userAgent.includes(key!))?.[1] ?? "unknown system";
  return `${browser} on ${os}`;
}

export function SessionsCard({
  sessions,
  devices,
  mfaEnabled,
}: {
  sessions: AccountSession[];
  devices: TrustedDeviceInfo[];
  mfaEnabled: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SessionActionResult | null>(null);
  const [proof, setProof] = useState("");
  const hasOthers = sessions.some((session) => !session.current);
  const currentUntrusted = sessions.some((session) => session.current && !session.trusted);

  function trust() {
    startTransition(async () => {
      setResult(await trustDeviceAction(mfaEnabled ? { code: proof } : { password: proof }));
      setProof("");
    });
  }

  function run(question: string, action: () => Promise<SessionActionResult>) {
    if (!window.confirm(question)) return;
    startTransition(async () => setResult(await action()));
  }

  return (
    <div className="rounded-2xl border bg-card p-6 sm:p-8">
      <h2 className="text-lg font-semibold tracking-tight">Devices and sessions</h2>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        These devices are signed in to your account. If you don&apos;t recognise one, sign it out and change your password.
      </p>

      <ul className="mt-4 divide-y divide-border">
        {sessions.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="text-sm font-medium">
                {deviceName(session.userAgent)}
                {session.current ? <span className="ml-2 text-xs text-muted-foreground">This device</span> : null}
                {session.trusted ? <span className="ml-2 text-xs text-muted-foreground">Trusted</span> : null}
              </p>
              <p className="text-xs text-muted-foreground" suppressHydrationWarning>
                Last active {new Date(session.lastActiveAt).toLocaleString()}
              </p>
            </div>
            {session.current ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => run("Sign out this device?", () => revokeSessionAction(session.id))}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>

      {hasOthers ? (
        <Button
          type="button"
          variant="destructive"
          className="mt-4"
          disabled={pending}
          onClick={() => run("Sign out all other devices?", revokeOtherSessionsAction)}
        >
          Sign out all other devices
        </Button>
      ) : null}
      {result ? (
        <p role="status" className={`mt-3 text-sm ${result.ok ? "text-muted-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}

      {currentUntrusted ? (
        <div className="mt-6 border-t border-border pt-4">
          <label htmlFor="trust-proof" className="block text-sm font-medium">
            Trust this device
          </label>
          <p className="text-xs text-muted-foreground">
            Enter your {mfaEnabled ? "authenticator or backup code" : "current password"} to confirm it&apos;s you.
          </p>
          <div className="mt-2 flex gap-2">
            <Input
              id="trust-proof"
              type={mfaEnabled ? "text" : "password"}
              autoComplete={mfaEnabled ? "one-time-code" : "current-password"}
              value={proof}
              onChange={(event) => setProof(event.target.value)}
            />
            <Button type="button" disabled={pending || !proof} onClick={trust}>
              Trust
            </Button>
          </div>
        </div>
      ) : null}

      {devices.length ? (
        <div className="mt-6 border-t border-border pt-4">
          <h3 className="text-sm font-medium">Trusted devices</h3>
          <ul className="divide-y divide-border">
            {devices.map((device) => (
              <li key={device.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm">{deviceName(device.userAgent)}</p>
                  <p className="text-xs text-muted-foreground" suppressHydrationWarning>
                    Last used {new Date(device.lastUsedAt).toLocaleString()}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => run("Remove this trusted device and sign it out?", () => removeDeviceAction(device.id))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
