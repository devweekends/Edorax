"use client";

import { useState } from "react";
import { BookMarked, Mail, PauseCircle, Send } from "lucide-react";
import {
  REVIEW_DIGEST_FREQUENCIES,
  REVIEW_DIGEST_ITEM_COUNTS,
  type ReviewDigestFrequency,
  type ReviewDigestItemCount,
  type ReviewDigestSendNowResult,
  type ReviewDigestSettings,
  type ReviewDigestSettingsUpdate,
} from "@/shared/api/review-digest";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/app-toast";
import { ApiError, apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const FREQUENCY_LABELS: Record<ReviewDigestFrequency, { label: string; hint: string }> = {
  OFF: { label: "Off", hint: "No scheduled digests" },
  WEEKLY: { label: "Weekly", hint: "Sundays in your timezone" },
  THREE_PER_WEEK: { label: "3x a week", hint: "Mon, Wed & Fri" },
  DAILY: { label: "Daily", hint: "Up to once a day" },
};

const SEND_HOURS = Array.from({ length: 16 }, (_, i) => i + 6); // 06:00 .. 21:00 local time

function formatHour(hour: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:00 ${suffix}`;
}

export function ReviewDigestSettingsCard({ initial }: { initial: ReviewDigestSettings | null }) {
  const [settings, setSettings] = useState<ReviewDigestSettings | null>(initial);
  const [saving, setSaving] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);

  if (!settings) return null;

  async function save(patch: ReviewDigestSettingsUpdate) {
    if (!settings) return;
    const previous = settings;
    setSettings({
      ...settings,
      ...patch,
      pausedAt: patch.resume || (patch.frequency && patch.frequency !== "OFF") ? null : settings.pausedAt,
    });
    setSaving(true);
    try {
      const updated = await apiFetch<ReviewDigestSettings>("/api/v1/learner/review-digest", {
        method: "PUT",
        json: patch,
      });
      setSettings(updated);
      toast("Review email preferences saved.", "success");
    } catch (error) {
      setSettings(previous);
      toast(error instanceof ApiError ? error.message : "Could not save review digest preferences.");
    } finally {
      setSaving(false);
    }
  }

  async function sendPreview() {
    setSendingNow(true);
    try {
      const result = await apiFetch<ReviewDigestSendNowResult>("/api/v1/learner/review-digest/send-now", {
        method: "POST",
      });
      toast(`Sent a preview digest with ${result.itemCount} note${result.itemCount === 1 ? "" : "s"}.`, "success");
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "Could not send a preview email right now.");
    } finally {
      setSendingNow(false);
    }
  }

  return (
    <section className="rounded-2xl border bg-card p-6 sm:p-8" aria-labelledby="review-digest-heading">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <BookMarked className="size-5" aria-hidden />
          </span>
          <div>
            <h2 id="review-digest-heading" className="text-lg font-semibold tracking-tight">
              Edorax Review emails
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Periodic email recaps of your highlights, section notes, reflections, and approved written answers.
              Sent in your timezone ({settings.timezone}) once you have at least 3 saved notes.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={sendingNow || saving || settings.eligibleCount === 0}
          onClick={() => void sendPreview()}
        >
          <Send className="size-3.5" aria-hidden />
          {sendingNow ? "Sending..." : "Send preview email"}
        </Button>
      </div>

      {settings.pausedAt ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <div className="flex items-center gap-2 text-foreground">
            <PauseCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
            <span>Paused after 60 days away.</span>
          </div>
          <Button type="button" size="sm" disabled={saving} onClick={() => void save({ resume: true })}>
            Resume digests
          </Button>
        </div>
      ) : null}

      <div className="mt-6 space-y-5">
        <div>
          <span className="block text-sm font-medium">Frequency</span>
          <div className="mt-2 grid gap-2 sm:grid-cols-4">
            {REVIEW_DIGEST_FREQUENCIES.map((freq) => {
              const active = settings.frequency === freq;
              const info = FREQUENCY_LABELS[freq];
              return (
                <button
                  key={freq}
                  type="button"
                  disabled={saving}
                  onClick={() => void save({ frequency: freq })}
                  aria-pressed={active}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-left transition-colors",
                    active
                      ? "border-primary bg-primary/10 text-foreground"
                      : "bg-background/60 hover:border-foreground/30",
                    saving && "opacity-60",
                  )}
                >
                  <span className="block text-sm font-semibold">{info.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{info.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className="block text-sm font-medium">Notes per email</span>
            <div className="mt-2 flex gap-2">
              {REVIEW_DIGEST_ITEM_COUNTS.map((count) => {
                const active = settings.itemsPerEmail === count;
                return (
                  <button
                    key={count}
                    type="button"
                    disabled={saving || settings.frequency === "OFF"}
                    onClick={() => void save({ itemsPerEmail: count as ReviewDigestItemCount })}
                    aria-pressed={active}
                    className={cn(
                      "flex-1 rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : "bg-background/60 hover:border-foreground/30",
                      (saving || settings.frequency === "OFF") && "opacity-60",
                    )}
                  >
                    {count}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="review-digest-hour" className="block text-sm font-medium">
              Delivery time ({settings.timezone})
            </label>
            <select
              id="review-digest-hour"
              value={settings.sendHourLocal}
              disabled={saving || settings.frequency === "OFF"}
              onChange={(e) => void save({ sendHourLocal: Number(e.target.value) })}
              className="mt-2 h-10 w-full rounded-xl border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
            >
              {SEND_HOURS.map((hour) => (
                <option key={hour} value={hour}>
                  {formatHour(hour)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label
          className={cn(
            "flex cursor-pointer items-center justify-between gap-3 rounded-xl border bg-background/60 px-4 py-3 transition-colors hover:border-foreground/30",
            (saving || settings.frequency === "OFF") && "opacity-60",
          )}
        >
          <span className="flex items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
              <Mail className="size-3.5" aria-hidden />
            </span>
            <span>
              <span className="block text-sm font-medium">Include short passed code solutions</span>
              <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                Resurface concise passing exercises (15 lines or fewer) alongside highlights and written notes.
              </span>
            </span>
          </span>
          <Switch
            checked={settings.includeCode}
            disabled={saving || settings.frequency === "OFF"}
            onCheckedChange={(checked) => void save({ includeCode: checked })}
            aria-label="Include short passed code solutions"
          />
        </label>

        <p className="text-xs leading-5 text-muted-foreground">
          {settings.eligibleCount === 0
            ? "No eligible highlights or notes yet. Highlight passages or save reflections while reading to start."
            : `${settings.eligibleCount} eligible note${settings.eligibleCount === 1 ? "" : "s"} in your library${settings.eligibleCount < 3 ? " (save at least 3 for automatic scheduled emails)" : ""}.`}
        </p>
      </div>
    </section>
  );
}
