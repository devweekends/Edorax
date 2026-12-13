"use client";

import { useState } from "react";
import { RotateCcw, Sparkles } from "lucide-react";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { toast } from "@/components/ui/app-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ChapterAskDepth } from "@/shared/api/chapters";
import type {
  TutorInferredSignals,
  TutorPersonalizationProfile,
} from "@/shared/api/learner";
import { cn } from "@/lib/utils";

const INSTRUCTIONS_MAX = 500;

const EMPTY_PROFILE: TutorPersonalizationProfile = {
  instructions: "",
  role: "",
  analogyDomain: "",
  learningGoal: "",
  languagePreference: "",
  customNotes: [],
  useEdoraxSignals: true,
};

function PersonalizationProfileForm({
  profile,
  inferredSignals,
  saving,
  onSave,
}: {
  profile: TutorPersonalizationProfile;
  inferredSignals?: TutorInferredSignals;
  saving: boolean;
  onSave: (next: TutorPersonalizationProfile) => Promise<boolean>;
}) {
  const [instructions, setInstructions] = useState(profile.instructions ?? "");
  const [useEdoraxSignals, setUseEdoraxSignals] = useState(profile.useEdoraxSignals ?? true);
  const [savedNotice, setSavedNotice] = useState(false);

  const savedTrimmed = (profile.instructions ?? "").trim();
  const isDirty = instructions.trim() !== savedTrimmed;

  const persistProfile = async (
    nextInstructions: string,
    nextSignals: boolean,
    notifySuccess = false
  ) => {
    const ok = await onSave({
      instructions: nextInstructions.trim(),
      role: "",
      analogyDomain: "",
      learningGoal: "",
      languagePreference: "",
      customNotes: [],
      useEdoraxSignals: nextSignals,
    });
    if (ok) {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
      if (notifySuccess) toast("Instructions saved.", "success");
    } else {
      toast("Could not save instructions right now.", "error");
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isDirty || saving) return;
    await persistProfile(instructions, useEdoraxSignals, true);
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-2.5 rounded-md border border-border bg-secondary/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">Tutor instructions</span>
        <div className="flex items-center gap-2 text-[11px] tabular-nums">
          {saving ? (
            <span className="text-muted-foreground">Saving…</span>
          ) : isDirty ? (
            <span className="font-medium text-amber-600 dark:text-amber-400">Unsaved</span>
          ) : savedNotice ? (
            <span className="font-medium text-primary">Saved</span>
          ) : null}
          <span className="text-muted-foreground">
            {instructions.length}/{INSTRUCTIONS_MAX}
          </span>
        </div>
      </div>

      <Textarea
        rows={3}
        maxLength={INSTRUCTIONS_MAX}
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
        onBlur={() => {
          if (isDirty && !saving) {
            void persistProfile(instructions, useEdoraxSignals, false);
          }
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && isDirty && !saving) {
            e.preventDefault();
            void persistProfile(instructions, useEdoraxSignals, true);
          }
        }}
        placeholder="Tell the AI Tutor your background, preferred analogies, or how you want explanations structured..."
        className="text-xs"
      />

      {isDirty ? (
        <div className="flex justify-end">
          <Button type="submit" size="xs" disabled={saving} className="h-7 px-2.5 text-[11px]">
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      ) : null}

      <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-2">
        <span>
          <span className="block font-medium text-foreground">Use my Edorax profile &amp; activity</span>
          <span className="block text-[11px] text-muted-foreground">
            Adapt using onboarding, skills, voice sessions, and course quizzes
          </span>
        </span>
        <input
          type="checkbox"
          checked={useEdoraxSignals}
          disabled={saving}
          onChange={(e) => {
            const nextVal = e.target.checked;
            setUseEdoraxSignals(nextVal);
            void persistProfile(instructions, nextVal, false);
          }}
          className="size-4 shrink-0 accent-primary"
        />
      </label>

      {useEdoraxSignals &&
      inferredSignals &&
      (inferredSignals.onboardingSummary ||
        inferredSignals.skills.length > 0 ||
        inferredSignals.voiceReviewConcepts.length > 0 ||
        inferredSignals.voiceStrongConcepts.length > 0) ? (
        <div className="space-y-1.5 rounded-md border border-border/70 bg-background/60 p-2 text-[11px]">
          <span className="block font-medium text-muted-foreground">Active Edorax context</span>
          <div className="flex flex-wrap gap-1">
            {inferredSignals.onboardingSummary ? (
              <span className="rounded bg-secondary px-1.5 py-0.5 text-foreground">
                {inferredSignals.onboardingSummary}
              </span>
            ) : null}
            {inferredSignals.skills.slice(0, 4).map((skill) => (
              <span key={skill} className="rounded bg-secondary px-1.5 py-0.5 text-foreground">
                {skill}
              </span>
            ))}
            {inferredSignals.voiceReviewConcepts.slice(0, 3).map((topic) => (
              <span
                key={topic}
                className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-foreground"
              >
                Review: {topic}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </form>
  );
}

/** Displays automatic mastery/blind-spot snapshot plus custom Tutor instructions in Settings. */
export function TutorPersonalizationSettings({
  depth,
  onChangeDepth,
}: {
  depth: ChapterAskDepth;
  onChangeDepth: (depth: ChapterAskDepth) => void;
}) {
  const { personalization } = useAskChapter();
  const data = personalization.data;
  const profile = data?.profile ?? EMPTY_PROFILE;
  const summary = data?.summary;
  const profileKey = JSON.stringify({
    instructions: profile.instructions ?? "",
    useEdoraxSignals: profile.useEdoraxSignals ?? true,
  });

  return (
    <div className="space-y-3">
      {summary && summary.totalAnswered > 0 ? (
        <div className="space-y-2 rounded-md border border-border bg-secondary/40 p-3">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-foreground">
              <span>Your learning snapshot</span>
              <span className="text-[11px] font-normal text-muted-foreground">
                Accuracy <strong className="text-foreground">{summary.accuracyPct}%</strong> · {summary.totalAnswered} answered
              </span>
            </summary>

            <div className="mt-2.5 space-y-2 border-t border-border/60 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                {summary.calibrationPct !== null ? (
                  <span>
                    Calibration:{" "}
                    <strong className="text-foreground">{summary.calibrationPct}%</strong>
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  disabled={personalization.saving}
                  onClick={() => void personalization.clearMastery()}
                  className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-destructive"
                >
                  <RotateCcw className="size-3" aria-hidden />
                  <span>Reset mastery</span>
                </button>
              </div>

              {summary.blindSpots.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    Blind spots (high confidence misses)
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {summary.blindSpots.map((topic) => (
                      <span
                        key={topic}
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-foreground"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {summary.struggles.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-muted-foreground">Needs reinforcement</p>
                  <div className="flex flex-wrap gap-1">
                    {summary.struggles.map((topic) => (
                      <span
                        key={topic}
                        className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {summary.strengths.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-muted-foreground">Strengths</p>
                  <div className="flex flex-wrap gap-1">
                    {summary.strengths.map((topic) => (
                      <span
                        key={topic}
                        className={cn(
                          "rounded border border-ok/40 bg-ok-soft/60 px-1.5 py-0.5 text-[11px] text-foreground"
                        )}
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </details>

          {summary.suggestedDepthNudge && summary.suggestedDepthNudge !== depth ? (
            <button
              type="button"
              onClick={() => onChangeDepth(summary.suggestedDepthNudge!)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-primary/20"
            >
              <Sparkles className="size-3 text-primary" aria-hidden />
              <span>
                {summary.suggestedDepthNudge === "deep"
                  ? "Accuracy is high — switch to Deep depth"
                  : "Tough patch — switch to Simple depth"}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      <PersonalizationProfileForm
        key={profileKey}
        profile={profile}
        inferredSignals={data?.inferredSignals}
        saving={personalization.saving}
        onSave={personalization.saveProfile}
      />
    </div>
  );
}
