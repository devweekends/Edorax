"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Link2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const LAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Gives a one-time code to paste into the Codespace. The code makes a token that can only tick this lab's steps. */
export function CodespaceConnect({ challenge, lab }: { challenge: string; lab: string }) {
  const valid = CHALLENGE.test(challenge) && LAB.test(lab) && lab.length <= 80;
  const [code, setCode] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  async function connect() {
    setBusy(true);
    setError("");
    try {
      const answer = await apiFetch<{ code: string; expiresInSeconds: number }>("/api/v1/shell-labs/codespaces/authorize", { method: "POST", json: { challenge, lab } });
      setCode(answer.code);
      setSecondsLeft(answer.expiresInSeconds);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Edorax could not make a code just now. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const expired = Boolean(code) && secondsLeft <= 0;

  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-11 place-items-center rounded-md bg-secondary text-primary">
          <Link2 className="size-6" />
        </span>
        <h1 className="text-3xl tracking-[-0.02em]">Connect your Codespace</h1>
      </div>

      {!valid ? (
        <p className="mt-6 text-base" role="alert">
          This link is not valid. Run <code className="font-mono">lab connect</code> in your Codespace for a new one.
        </p>
      ) : (
        <>
          <p className="mt-4 text-base text-muted-foreground">
            Your Codespace will tick the steps of this lab on your Edorax lab page as you pass them. To link it to your account, press Connect, then copy the code into the Codespace terminal.
          </p>

          {!code || expired ? (
            <div className="mt-6 space-y-3">
              <Button size="lg" onClick={() => void connect()} disabled={busy}>
                {expired ? "Make a new code" : "Connect"}
              </Button>
              {expired && <p className="text-base text-muted-foreground">That code ran out. Make a new one.</p>}
            </div>
          ) : (
            <div className="mt-6 space-y-3" role="status">
              <p className="text-base font-bold">Copy this code into the Codespace terminal</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md border border-border bg-card p-3 font-mono text-sm">{code}</code>
                <Button
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard.writeText(code).then(() => setCopied(true));
                  }}
                  aria-label="Copy the code"
                >
                  {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">It works once, and for {secondsLeft} more seconds.</p>
            </div>
          )}

          {error && (
            <p className="mt-4 text-base text-red-700" role="alert">
              {error}
            </p>
          )}

          <p className="mt-8 flex gap-2.5 text-sm text-muted-foreground">
            <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              The connection can only tick steps of this one lab. It cannot read your account, and it runs out after 12 hours. Edorax never asks for your GitHub password or token.
            </span>
          </p>
        </>
      )}
    </main>
  );
}
