"use client";

import { useEffect, useId, useRef } from "react";
import { Square, Volume2 } from "lucide-react";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import { CLOUD_VOICE_OPTIONS } from "@/lib/read-aloud/types";
import { filterEnglishVoices } from "@/lib/read-aloud/voice-selection";
import type { VoiceTtsVoiceName } from "@/shared/voice/schema";

export const VOICE_PREVIEW_SNIPPET_ID = "voice-preview";
export const VOICE_PREVIEW_TEXT =
  "Hi, I'm your Edorax tutor. Let's walk through this chapter together.";

/**
 * Shared Browser / Cloud voice picker with an inline Preview / Stop control, rendered inside both
 * AI Tutor Settings and the Read-Aloud popover so voice choice stays in sync.
 */
export function VoiceSelectorField() {
  const readAloud = useChapterReadAloudOptional();
  const readAloudRef = useRef(readAloud);
  const selectId = useId();

  useEffect(() => {
    readAloudRef.current = readAloud;
  }, [readAloud]);

  useEffect(() => {
    return () => {
      readAloudRef.current?.stopSnippet(VOICE_PREVIEW_SNIPPET_ID);
    };
  }, []);

  if (!readAloud?.enabled) return null;

  const { settings, voices, cloudVoiceAvailable, speakingSnippetId, speakSnippet, stopSnippet, updateSettings } =
    readAloud;
  const effectiveEngine = cloudVoiceAvailable === false ? "browser" : settings.engine;
  const isPreviewing = speakingSnippetId === VOICE_PREVIEW_SNIPPET_ID;
  const englishVoices = filterEnglishVoices(voices);
  const selectedBrowserVoice = englishVoices.some((voice) => voice.voiceURI === settings.browserVoiceUri)
    ? settings.browserVoiceUri
    : "";

  const handleTogglePreview = () => {
    if (isPreviewing) {
      stopSnippet(VOICE_PREVIEW_SNIPPET_ID);
      return;
    }
    speakSnippet(VOICE_PREVIEW_TEXT, VOICE_PREVIEW_SNIPPET_ID);
  };

  return (
    <div>
      <label htmlFor={selectId} className="mb-1 block text-muted-foreground">
        {effectiveEngine === "cloud" ? "Cloud voice" : "Browser voice"}
      </label>
      <div className="flex items-center gap-1.5">
        {effectiveEngine === "cloud" ? (
          <select
            id={selectId}
            aria-label="Cloud voice"
            value={settings.cloudVoiceName}
            onChange={(event) => {
              stopSnippet(VOICE_PREVIEW_SNIPPET_ID);
              updateSettings({ cloudVoiceName: event.target.value as VoiceTtsVoiceName });
            }}
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground"
          >
            {CLOUD_VOICE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : englishVoices.length > 0 ? (
          <select
            id={selectId}
            aria-label="Browser voice"
            value={selectedBrowserVoice}
            onChange={(event) => {
              stopSnippet(VOICE_PREVIEW_SNIPPET_ID);
              updateSettings({ browserVoiceUri: event.target.value });
            }}
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground"
          >
            <option value="">Auto (clean adult voice)</option>
            {englishVoices.map((voice) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>
                {voice.name} ({voice.lang})
              </option>
            ))}
          </select>
        ) : (
          <div
            id={selectId}
            title="This device has no English voices, so your system voice is used."
            className="flex h-8 min-w-0 flex-1 items-center truncate rounded-md border border-border bg-background px-2.5 text-xs text-muted-foreground"
          >
            No English voices found
          </div>
        )}

        <button
          type="button"
          onClick={handleTogglePreview}
          aria-pressed={isPreviewing}
          aria-label={isPreviewing ? "Stop voice preview" : "Preview voice"}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
        >
          {isPreviewing ? <Square className="size-3 fill-current" aria-hidden /> : <Volume2 className="size-3.5" aria-hidden />}
          <span>{isPreviewing ? "Stop" : "Preview"}</span>
        </button>
      </div>
    </div>
  );
}
