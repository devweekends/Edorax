"use client";

import { useId } from "react";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import {
  CHAPTER_END_ACTION_OPTIONS,
  formatVoiceSnoozeRemaining,
  GUIDED_ACTION_OPTIONS,
  GUIDED_BOUNDARY_OPTIONS,
  GUIDED_DISPLAY_OPTIONS,
  isVoiceSnoozed,
} from "@/lib/read-aloud/checkpoints";
import type {
  ChapterEndActionMode,
  GuidedActionMode,
  GuidedBoundaryMode,
} from "@/lib/read-aloud/types";
import { cn } from "@/lib/utils";

/**
 * Shared Guided Mode controls rendered inside both the Read-Aloud settings popover
 * and the AI Tutor sidebar drawer so boundary, display mode, and checkpoint action stay in sync.
 */
export function GuidedModeSettingsFields({
  showMasterToggle = false,
}: {
  showMasterToggle?: boolean;
}) {
  const readAloud = useChapterReadAloudOptional();
  const boundaryId = useId();
  const actionId = useId();
  const chapterEndId = useId();

  if (!readAloud?.enabled) return null;
  const { settings, state, updateSettings } = readAloud;

  return (
    <div className="space-y-2.5 text-xs">
      {showMasterToggle ? (
        <label className="flex cursor-pointer items-center justify-between gap-2 font-medium text-foreground">
          <span>Guided reading pauses</span>
          <input
            type="checkbox"
            checked={settings.guidedMode}
            onChange={(e) => updateSettings({ guidedMode: e.target.checked })}
            className="size-4 accent-primary"
          />
        </label>
      ) : null}

      {settings.guidedMode || !showMasterToggle ? (
        <>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor={boundaryId} className="text-muted-foreground">
                When to pause
              </label>
              {settings.guidedMode && settings.guidedBoundary === "ai" ? (
                <span className="font-mono text-[10px] text-muted-foreground">
                  {state.aiCheckpointsStatus === "planning"
                    ? "Planning..."
                    : state.aiCheckpointsStatus === "ready" && state.aiCheckpointsCount > 0
                      ? `${state.aiCheckpointsCount} ready`
                      : state.aiCheckpointsStatus === "error"
                        ? "Using sections"
                        : ""}
                </span>
              ) : null}
            </div>
            <select
              id={boundaryId}
              value={settings.guidedBoundary}
              onChange={(e) => updateSettings({ guidedBoundary: e.target.value as GuidedBoundaryMode })}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
            >
              {GUIDED_BOUNDARY_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="mb-1 text-muted-foreground">Show check-ins in</div>
            <div className="grid grid-cols-2 gap-1.5">
              {GUIDED_DISPLAY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateSettings({ guidedDisplay: opt.id })}
                  className={cn(
                    "rounded-md border px-2 py-1.5 text-center font-medium leading-tight transition-colors",
                    settings.guidedDisplay === opt.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor={actionId} className="mb-1 block text-muted-foreground">
              At each pause
            </label>
            <select
              id={actionId}
              value={settings.guidedAction}
              onChange={(e) => updateSettings({ guidedAction: e.target.value as GuidedActionMode })}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
            >
              {GUIDED_ACTION_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {isVoiceSnoozed(settings.voiceSnoozedUntil) ? (
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground">
                <span>
                  Voice paused ({formatVoiceSnoozeRemaining(settings.voiceSnoozedUntil)}) · using Quiz
                </span>
                <button
                  type="button"
                  onClick={() => updateSettings({ voiceSnoozedUntil: 0 })}
                  className="font-semibold text-primary hover:underline"
                >
                  Resume voice
                </button>
              </div>
            ) : null}
          </div>
          <div>
            <label htmlFor={chapterEndId} className="mb-1 block text-muted-foreground">
              At chapter end
            </label>
            <select
              id={chapterEndId}
              value={settings.chapterEndAction}
              onChange={(e) => updateSettings({ chapterEndAction: e.target.value as ChapterEndActionMode })}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
            >
              {CHAPTER_END_ACTION_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </>
      ) : null}
    </div>
  );
}
