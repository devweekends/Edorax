"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

type Terms = { days: number; grant: number; lessonCost: number; tutorCost: number };
type Period = Omit<Terms, "days"> & { endsAt: string };
type Enabled = { enabled: true; balance: number } & ({ active: false } | ({ active: true } & Period));
export type PlanView = Enabled | { enabled: false };

const fields = [
  ["days", "Duration in days", 30],
  ["grant", "Build Credits to add", 100],
  ["lessonCost", "Credits per lesson request", 2],
  ["tutorCost", "Credits per live tutor session", 10],
] as const;

export function LearningPeriodPanel({ userId, email, plan }: { userId: string; email: string; plan: Enabled }) {
  const router = useRouter();
  const [draft, setDraft] = useState<(Terms & { requestId: string }) | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Period | null>(null);
  const active = plan.active ? plan : saved;

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    setDraft({
      days: Number(data.get("days")),
      grant: Number(data.get("grant")),
      lessonCost: Number(data.get("lessonCost")),
      tutorCost: Number(data.get("tutorCost")),
      requestId: crypto.randomUUID(),
    });
  }

  async function confirm() {
    if (!draft || pending) return;
    setPending(true);
    setError("");
    try {
      const result = await apiFetch<Period>("/api/v1/subscription/periods", {
        method: "POST", json: { userId, ...draft },
      });
      setSaved(result);
      setDraft(null);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not confirm activation. Retry with the same details.");
      if (cause instanceof ApiError && cause.code === "ALREADY_SUBSCRIBED") router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="learning-plan-title" className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="learning-plan-title" className="font-semibold">Learning subscription</h2>
        <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">Local testing only</span>
      </div>
      {(!saved || plan.active) && <p className="text-sm">Shared balance · {plan.balance} Build Credits</p>}
      {active ? (
        <div role="status" className="space-y-1 text-sm">
          <p className="font-medium">Active until {new Date(active.endsAt).toUTCString()}</p>
          <p>Granted {active.grant} credits. Lesson AI costs {active.lessonCost} per request and live tutoring costs {active.tutorCost} per session.</p>
        </div>
      ) : (
        <form onSubmit={review} className="space-y-4">
          <p className="text-sm text-muted-foreground">Sample values are editable. This grants credits immediately on confirmation. No payment or automatic renewal.</p>
          <fieldset disabled={Boolean(draft)} className="grid gap-4 sm:grid-cols-2">
            {fields.map(([name, label, value]) => (
              <label key={name} className="grid gap-1.5 text-sm font-medium">
                {label}
                <input name={name} type="number" min={1} max={name === "days" ? 366 : 1000000} step={1}
                  required defaultValue={value} className="rounded-md border bg-background px-3 py-2 tabular-nums" />
              </label>
            ))}
          </fieldset>
          {draft ? (
            <div className="space-y-3 rounded-lg bg-muted p-4 text-sm">
              <p className="break-words">Add {draft.grant} credits to {email} for a {draft.days}-day plan? Unspent credits stay in the wallet after expiry.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={pending} onClick={confirm}>{pending ? "Activating…" : "Confirm activation"}</Button>
                <Button type="button" variant="outline" disabled={pending} onClick={() => { setDraft(null); setError(""); }}>Edit details</Button>
              </div>
            </div>
          ) : <Button type="submit">Review activation</Button>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </form>
      )}
    </section>
  );
}
