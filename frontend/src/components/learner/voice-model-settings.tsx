"use client";

import { useId, useMemo, useState } from "react";
import { CheckCircle2, Volume2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  CLOUD_TTS_MODEL_OPTIONS,
  DEFAULT_READ_ALOUD_SETTINGS,
  DEFAULT_READ_ALOUD_SETTINGS_JSON,
  READ_ALOUD_SETTINGS_STORAGE_KEY,
  type ReadAloudSettings,
} from "@/lib/read-aloud/types";
import { useBrowserStorage } from "@/lib/use-browser-storage";
import { VOICE_TTS_MODELS, type VoiceTtsModelName } from "@/shared/voice/schema";

const VALID_MODELS = new Set<string>(VOICE_TTS_MODELS);

function readStoredVoiceModel(raw: string): "" | VoiceTtsModelName {
  try {
    const parsed = JSON.parse(raw) as Partial<ReadAloudSettings>;
    if (typeof parsed.cloudTtsModel === "string" && VALID_MODELS.has(parsed.cloudTtsModel)) {
      return parsed.cloudTtsModel as VoiceTtsModelName;
    }
    return DEFAULT_READ_ALOUD_SETTINGS.cloudTtsModel;
  } catch {
    return DEFAULT_READ_ALOUD_SETTINGS.cloudTtsModel;
  }
}

/** General settings card for choosing the learner's Cloud TTS speech model in Preferences. */
export function VoiceModelSettings() {
  const [settingsRaw, setSettingsRaw] = useBrowserStorage(
    READ_ALOUD_SETTINGS_STORAGE_KEY,
    DEFAULT_READ_ALOUD_SETTINGS_JSON
  );
  const [savedNotice, setSavedNotice] = useState(false);
  const selectId = useId();
  const cloudTtsModel = useMemo(() => readStoredVoiceModel(settingsRaw), [settingsRaw]);

  const handleChange = (nextModel: "" | VoiceTtsModelName) => {
    let base: Partial<ReadAloudSettings> = DEFAULT_READ_ALOUD_SETTINGS;
    try {
      base = { ...DEFAULT_READ_ALOUD_SETTINGS, ...(JSON.parse(settingsRaw) as Partial<ReadAloudSettings>) };
    } catch {
      base = DEFAULT_READ_ALOUD_SETTINGS;
    }
    setSettingsRaw(JSON.stringify({ ...base, cloudTtsModel: nextModel }));
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <section className="rounded-2xl border bg-card p-6 sm:p-8" aria-labelledby={`${selectId}-heading`}>
      <div className="mb-4 flex items-start justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-start gap-2.5">
          <Volume2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
          <div>
            <h2 id={`${selectId}-heading`} className="text-lg font-semibold tracking-tight">
              Voice model
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Choose which Gemini speech synthesis model Cloud Read-Aloud uses when running with your saved Gemini API key.
            </p>
          </div>
        </div>
        {savedNotice ? (
          <span role="status" className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ok">
            <CheckCircle2 className="size-3.5" aria-hidden />
            Saved
          </span>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor={selectId}>Cloud TTS model</Label>
        <select
          id={selectId}
          value={cloudTtsModel}
          onChange={(event) => handleChange(event.target.value as "" | VoiceTtsModelName)}
          className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {CLOUD_TTS_MODEL_OPTIONS.map((opt) => (
            <option key={opt.id || "default"} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
}
