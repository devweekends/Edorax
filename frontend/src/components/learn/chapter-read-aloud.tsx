"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  GraduationCap,
  Highlighter,
  Loader2,
  MousePointerClick,
  NotebookPen,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { ChapterEndCompactBar } from "@/components/learn/chapter-end-wrapup";
import {
  useChapterReadAloud,
  useChapterReadAloudOptional,
} from "@/components/learn/chapter-read-aloud-context";
import { GuidedModeSettingsFields } from "@/components/learn/guided-mode-settings";
import { VOICE_PREVIEW_SNIPPET_ID, VoiceSelectorField } from "@/components/learn/voice-selector-field";
import {
  buildActivityHintPrompt,
  buildChapterEndSummaryPrompt,
  buildCheckpointSummaryPrompt,
  buildCodeExplainPrompt,
  buildDiagramExplainPrompt,
  buildQuotedQuestion,
} from "@/lib/read-aloud/prompts";
import {
  HIGHLIGHT_THEMES,
  type CodeBlockMode,
  type GuidedBoundaryMode,
  type HighlightTheme,
  type ReadAloudState,
} from "@/lib/read-aloud/types";
import { cn } from "@/lib/utils";

const GUIDED_TITLES: Record<GuidedBoundaryMode, string> = {
  ai: "Guided reading: pause after each key idea and at exercises",
  section: "Guided reading: pause after each section and at exercises",
  paragraph: "Guided reading: pause after each paragraph and at exercises",
};

type Checkpoint = NonNullable<ReadAloudState["pausedForCheckpoint"]>;

function checkpointLabel({ kind, heading }: Checkpoint): string {
  if (kind === "chapter-end") return "Chapter complete";
  if (kind === "section") return `Section complete: ${heading}`;
  if (kind === "ai") return `Concept check: ${heading}`;
  return "Paused after paragraph";
}

/** What screen readers hear when reading stops, waits or ends. Plain playing and pausing stay silent. */
function playerAnnouncement(state: ReadAloudState): string {
  if (state.status === "playing" && state.voiceLoading) return "Loading voice";
  if (state.pausedForActivity) return `Reading paused: ${state.pausedForActivity.label}`;
  if (state.pausedForCheckpoint) return `Reading paused. ${checkpointLabel(state.pausedForCheckpoint)}`;
  return state.finishedChapter ? "Finished reading the chapter" : "";
}

const SPEED_OPTIONS = [0.75, 0.9, 1.0, 1.15, 1.25, 1.5, 1.75, 2.0];

/** Compact header button to launch live sentence-and-word read-aloud for any chapter. */
export function ReadAloudTrigger() {
  const ctx = useChapterReadAloudOptional();
  if (!ctx || !ctx.enabled) return null;

  const isPlaying = ctx.state.status === "playing";
  const isActive = ctx.barOpen || ctx.state.status !== "idle";
  const isLoading = isPlaying && ctx.state.voiceLoading;

  return (
    <div className="inline-flex items-center gap-1">
    <button
      type="button"
      onClick={() => {
        if (isPlaying) {
          ctx.pause();
        } else {
          ctx.play();
        }
      }}
      aria-pressed={isActive}
      title="Read this chapter aloud with live highlights (Alt+Shift+P)"
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
        isActive
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-muted"
      )}
    >
      {isLoading ? (
        <Loader2 className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : isPlaying ? (
        <Pause className="size-3.5 shrink-0" aria-hidden />
      ) : (
        <Volume2 className="size-3.5 shrink-0" aria-hidden />
      )}
      <span>{isLoading ? "Loading…" : isPlaying ? "Reading" : "Read aloud"}</span>
    </button>
    <button
      type="button"
      onClick={ctx.openSettings}
      aria-label="Open read-aloud settings"
      title="Choose a voice, speed and what to read before you start"
      className="grid size-8 place-items-center rounded-md border border-border bg-card text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <SlidersHorizontal className="size-3.5" aria-hidden />
    </button>
    </div>
  );
}

/** Docked mini-player for chapter read-aloud, centered cleanly along the bottom edge. */
export function ChapterReadAloudBar({
  focusMode = false,
  tutorCanDock = false,
}: {
  focusMode?: boolean;
  /** True where the Tutor opens as the docked sidebar, which shows its own pause card. */
  tutorCanDock?: boolean;
}) {
  const {
    enabled,
    cloudVoiceAvailable,
    barOpen,
    setBarOpen,
    state,
    settings,
    updateSettings,
    play,
    pause,
    resume,
    speakFeedbackAndContinue,
    stop,
    pauseForTutor,
    next,
    prev,
    clearError,
    dismissFinishedChapter,
    stopSnippet,
    settingsRequest,
    highlightActiveSentence,
  } = useChapterReadAloud();
  const { ask, sendAsk, triggerQuiz, triggerTeachBack, openWindow, windowOpen, setView } =
    useAskChapter();
  // The docked Tutor sidebar takes room on the right and already shows the pause card with Continue.
  const tutorDocked = tutorCanDock && windowOpen && ask.available;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsPanelRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const settingsOpenerRef = useRef<Element | null>(null);
  // Floating buttons sit above the player on small screens, whatever its height (see globals.css).
  const trackHeight = useCallback((element: HTMLDivElement) => {
    const root = document.documentElement;
    const update = () =>
      root.style.setProperty("--read-aloud-player-height", `${Math.ceil(element.offsetHeight) + 8}px`);
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => {
      observer.disconnect();
      root.style.removeProperty("--read-aloud-player-height");
    };
  }, []);
  // Open the panel when the header's settings button asks for it (adjusting state during render).
  const [handledSettingsRequest, setHandledSettingsRequest] = useState(settingsRequest);
  if (settingsRequest !== handledSettingsRequest) {
    setHandledSettingsRequest(settingsRequest);
    setSettingsOpen(true);
  }
  const focusedSettingsRequestRef = useRef(settingsRequest);
  useEffect(() => {
    // Opened from the header button: move focus into the panel so keyboard users land in it.
    if (!settingsOpen || focusedSettingsRequestRef.current === settingsRequest) return;
    focusedSettingsRequestRef.current = settingsRequest;
    settingsOpenerRef.current = document.activeElement;
    settingsPanelRef.current?.focus();
  }, [settingsRequest, settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!settingsRef.current?.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Focus would be lost with the panel: give it back to the button that opened it.
      if (settingsPanelRef.current?.contains(document.activeElement)) {
        const opener = settingsOpenerRef.current;
        (opener instanceof HTMLButtonElement && opener.isConnected
          ? opener
          : settingsButtonRef.current
        )?.focus();
      }
      setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [settingsOpen]);

  if (!enabled || (!barOpen && state.status === "idle" && !state.error && !state.finishedChapter)) {
    return null;
  }

  const isPlaying = state.status === "playing";
  const isPaused = state.status === "paused";
  const isLoading = isPlaying && state.voiceLoading;
  const countLabel =
    state.totalSentences > 0 && state.sentenceIndex >= 0
      ? `${state.sentenceIndex + 1}/${state.totalSentences}`
      : state.totalSentences > 0
        ? `0/${state.totalSentences}`
        : "";

  const handleTogglePlay = () => {
    if (isPlaying) pause();
    else if (isPaused) resume();
    else play();
  };

  const handleAskAboutActive = () => {
    if (!ask.available) return;
    openWindow();
    const prompt = buildQuotedQuestion("Explain this clearly: ", state.activeSentenceText);
    pauseForTutor();
    void sendAsk(prompt);
  };

  const handleActivityHint = () => {
    if (!ask.available || !state.pausedForActivity) return;
    openWindow();
    void sendAsk(
      buildActivityHintPrompt(state.pausedForActivity.label, state.pausedForActivity.promptText),
      { style: "socratic" }
    );
  };

  const handleExplainActivity = () => {
    if (!ask.available || !state.pausedForActivity) return;
    openWindow();
    const { kind, label, promptText, summary } = state.pausedForActivity;
    const prompt =
      kind === "diagram"
        ? buildDiagramExplainPrompt(label, promptText, summary)
        : buildCodeExplainPrompt(label, promptText, summary);
    void sendAsk(prompt);
  };

  const handleCheckpointSummary = () => {
    if (!ask.available || !state.pausedForCheckpoint) return;
    openWindow();
    void sendAsk(
      state.pausedForCheckpoint.kind === "chapter-end"
        ? buildChapterEndSummaryPrompt(state.pausedForCheckpoint.hasChapterRecap)
        : buildCheckpointSummaryPrompt(
            state.pausedForCheckpoint.heading,
            state.pausedForCheckpoint.excerpt
          )
    );
  };

  const handleCheckpointQuiz = () => {
    if (!ask.available || !state.pausedForCheckpoint) return;
    openWindow();
    void triggerQuiz(
      state.pausedForCheckpoint.kind === "chapter-end" ? "" : state.pausedForCheckpoint.heading,
      state.pausedForCheckpoint.quizCount ?? 1
    );
  };

  const handleCheckpointVoice = () => {
    if (!ask.available || !state.pausedForCheckpoint) return;
    triggerTeachBack(state.pausedForCheckpoint);
    openWindow();
  };

  return (
    <div
      ref={trackHeight}
      role="region"
      aria-label="Chapter read-aloud player"
      className={cn(
        "fixed left-1/2 z-40 mb-[var(--audiobook-bar-space,0px)] w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2",
        "[&_:is(button,select,input,summary):focus-visible]:outline-3 [&_:is(button,select,input,summary):focus-visible]:outline-offset-1 [&_:is(button,select,input,summary):focus-visible]:outline-focus",
        // Beside the docked Tutor (340, 360 or 380px wide), center in the space that is left.
        tutorDocked
          ? "md:left-[calc(50%-170px)] md:max-w-[min(42rem,calc(100vw-340px-1.5rem))] xl:left-[calc(50%-180px)] 2xl:left-[calc(50%-190px)]"
          : "sm:max-w-[min(42rem,calc(100vw-1.5rem))] xl:max-w-3xl",
        focusMode ? "bottom-20" : "bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6"
      )}
    >
      <p role="status" className="sr-only">
        {playerAnnouncement(state)}
      </p>
      {state.error ? (
        <div role="alert" className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-card px-3 py-2 text-xs text-foreground shadow-md">
          <span>{state.error}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss read-aloud error"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      ) : null}

      {state.pausedForActivity && !tutorDocked ? (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground shadow-md">
          {state.pausedForActivity.kind === "diagram" || state.pausedForActivity.kind === "code" ? (
            <>
              <span className="font-semibold">
                Paused on {state.pausedForActivity.label}
              </span>
              <span className="text-muted-foreground">
                {state.pausedForActivity.kind === "diagram"
                  ? "Inspect the visual above, or ask the Tutor to explain it."
                  : "Review the code above, or ask the Tutor to explain it."}
              </span>
              {ask.available && !windowOpen ? (
                <button
                  type="button"
                  onClick={handleExplainActivity}
                  className="rounded border border-border px-2 py-1 font-medium hover:bg-muted"
                >
                  {state.pausedForActivity.kind === "diagram" ? "Explain diagram" : "Explain code"}
                </button>
              ) : null}
            </>
          ) : (
            <>
              <span className="font-semibold">
                Paused for {state.pausedForActivity.label}
              </span>
              <span className="text-muted-foreground">Try it above, then continue.</span>
              {ask.available && !windowOpen ? (
                <button
                  type="button"
                  onClick={handleActivityHint}
                  className="rounded border border-border px-2 py-1 font-medium hover:bg-muted"
                >
                  Hint
                </button>
              ) : null}
              {state.pausedForActivity.feedback ? (
                <button
                  type="button"
                  onClick={speakFeedbackAndContinue}
                  className="rounded bg-primary px-2.5 py-1 font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  Read feedback
                </button>
              ) : null}
            </>
          )}
          <button
            type="button"
            onClick={resume}
            className="rounded border border-border px-2 py-1 font-medium hover:bg-muted"
          >
            Continue
          </button>
        </div>
      ) : state.pausedForCheckpoint && state.pausedForCheckpoint.displayMode !== "modal" && !tutorDocked ? (
        windowOpen ? (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs text-foreground shadow-md">
            <span className="font-semibold">
              Paused at checkpoint — open in AI Tutor
            </span>
            <button
              type="button"
              onClick={resume}
              className="rounded bg-primary px-2.5 py-1 font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {state.pausedForCheckpoint.kind === "chapter-end" ? "Finish" : "Continue"}
            </button>
          </div>
        ) : (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground shadow-md">
            <span className="font-semibold">
              {checkpointLabel(state.pausedForCheckpoint)}
            </span>
            {ask.available ? (
              <>
                <button
                  type="button"
                  onClick={handleCheckpointSummary}
                  className="rounded border border-border px-2 py-1 font-medium hover:bg-muted"
                >
                  Summarize
                </button>
                <button
                  type="button"
                  onClick={handleCheckpointQuiz}
                  className="rounded border border-border px-2 py-1 font-medium hover:bg-muted"
                >
                  Quiz
                </button>
                <button
                  type="button"
                  onClick={handleCheckpointVoice}
                  className="rounded border border-border px-2 py-1 font-medium hover:bg-muted"
                >
                  Voice Check
                </button>
              </>
            ) : null}
            <button
              type="button"
              onClick={resume}
              className="rounded bg-primary px-2.5 py-1 font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {state.pausedForCheckpoint.kind === "chapter-end" ? "Finish" : "Continue"}
            </button>
          </div>
        )
      ) : state.finishedChapter ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs text-foreground shadow-md">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="size-3.5 text-primary" aria-hidden />
            Finished reading
          </span>
          <div className="flex items-center gap-1.5">
            <ChapterEndCompactBar onDismiss={dismissFinishedChapter} />
            <button
              type="button"
              onClick={dismissFinishedChapter}
              aria-label="Dismiss chapter finished"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}

      <div className="relative flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card/95 px-2 py-1.5 text-card-foreground shadow-lg backdrop-blur-sm">
        <button
          type="button"
          onClick={prev}
          disabled={state.totalSentences === 0}
          aria-label="Previous sentence"
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <SkipBack className="size-4" aria-hidden />
        </button>

        <button
          type="button"
          onClick={handleTogglePlay}
          title={isLoading ? "Loading the voice. Press to pause." : undefined}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/90"
        >
          {isLoading ? (
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : isPlaying ? (
            <Pause className="size-3.5" aria-hidden />
          ) : (
            <Play className="size-3.5" aria-hidden />
          )}
          <span>{isLoading ? "Loading…" : isPlaying ? "Pause" : isPaused ? "Resume" : "Read"}</span>
        </button>

        <button
          type="button"
          onClick={next}
          disabled={state.totalSentences === 0}
          aria-label="Next sentence"
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <SkipForward className="size-4" aria-hidden />
        </button>

        <button
          type="button"
          onClick={stop}
          disabled={state.status === "idle"}
          aria-label="Stop reading"
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <Square className="size-3.5" aria-hidden />
        </button>

        <select
          aria-label="Reading speed"
          value={settings.rate}
          onChange={(e) => updateSettings({ rate: Number(e.target.value) })}
          className="h-8 rounded-md border border-border bg-background px-1.5 font-mono text-xs text-foreground"
        >
          {SPEED_OPTIONS.map((spd) => (
            <option key={spd} value={spd}>
              {spd}x
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => updateSettings({ guidedMode: !settings.guidedMode })}
          aria-pressed={settings.guidedMode}
          aria-label="Guided reading"
          title={GUIDED_TITLES[settings.guidedBoundary]}
          className={cn(
            "inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors",
            settings.guidedMode
              ? "border-primary bg-primary/10 text-foreground"
              : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          <GraduationCap className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">Guided</span>
        </button>

        <button
          type="button"
          onClick={() => updateSettings({ clickToRead: !settings.clickToRead })}
          aria-pressed={settings.clickToRead}
          aria-label="Click a sentence to read from it"
          title="Click any sentence in the chapter to read from there (or hold Alt+Click)"
          className={cn(
            "inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors",
            settings.clickToRead
              ? "border-primary bg-primary/10 text-foreground"
              : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          <MousePointerClick className="size-3.5" aria-hidden />
        </button>

        {ask.available && state.activeSentenceText ? (
          <button
            type="button"
            onClick={handleAskAboutActive}
            title="Ask AI about the active sentence"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Sparkles className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">Ask</span>
          </button>
        ) : null}

        {state.activeSentenceText ? (
          <>
            <button
              type="button"
              onClick={() => highlightActiveSentence()}
              aria-label="Highlight this sentence"
              title="Highlight the sentence being read"
              className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium text-foreground hover:bg-muted"
            >
              <Highlighter className="size-3.5" aria-hidden />
              <span className="hidden xl:inline">Highlight</span>
            </button>
            <button
              type="button"
              onClick={() => highlightActiveSentence({ note: true })}
              aria-label="Add a note to this sentence"
              title="Pause and add a note to the sentence being read"
              className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium text-foreground hover:bg-muted"
            >
              <NotebookPen className="size-3.5" aria-hidden />
              <span className="hidden xl:inline">Note</span>
            </button>
          </>
        ) : null}

        {countLabel ? (
          <span className="px-1 font-mono text-[11px] tabular-nums text-muted-foreground">
            {countLabel}
          </span>
        ) : null}

        <div ref={settingsRef}>
          <button
            type="button"
            ref={settingsButtonRef}
            onClick={(event) => {
              settingsOpenerRef.current = event.currentTarget;
              setSettingsOpen((open) => !open);
            }}
            aria-expanded={settingsOpen}
            aria-label="Read-aloud settings"
            className={cn(
              "grid size-8 place-items-center rounded-md hover:bg-muted",
              settingsOpen ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden />
          </button>

          {settingsOpen ? (
            <div
              ref={settingsPanelRef}
              tabIndex={-1}
              role="group"
              aria-label="Read-aloud settings"
              data-read-aloud-settings="true"
              className="absolute inset-x-0 bottom-full z-50 mb-2 max-h-[min(34rem,calc(100dvh-11rem))] sm:left-auto sm:w-72 overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-3.5 text-xs text-card-foreground shadow-xl"
            >
              <div className="mb-2.5 font-bold text-foreground">Read-aloud settings</div>

              <div className="space-y-3">
                {(() => {
                  const cloudDisabled = cloudVoiceAvailable === false;
                  const effectiveEngine = cloudDisabled ? "browser" : settings.engine;
                  return (
                    <>
                      <div>
                        <div className="mb-1 text-muted-foreground">Voice engine</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              ["browser", "Browser (Free)"],
                              ["cloud", "Cloud voice"],
                            ] as const
                          ).map(([id, label]) => {
                            const isCloudDisabled = id === "cloud" && cloudDisabled;
                            return (
                              <button
                                key={id}
                                type="button"
                                disabled={isCloudDisabled}
                                aria-pressed={effectiveEngine === id}
                                title={
                                  isCloudDisabled
                                    ? "Cloud voice isn't configured on this server — using browser voice."
                                    : undefined
                                }
                                onClick={() => {
                                  stopSnippet(VOICE_PREVIEW_SNIPPET_ID);
                                  updateSettings({ engine: id });
                                }}
                                className={cn(
                                  "rounded-md border px-2 py-1.5 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                  effectiveEngine === id
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border hover:bg-muted"
                                )}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                        {cloudDisabled ? (
                          <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
                            Cloud voice isn&apos;t configured on this server — using browser voice.
                          </p>
                        ) : null}
                      </div>

                      <VoiceSelectorField />
                    </>
                  );
                })()}

                <div>
                  <div className="mb-1 text-muted-foreground">Highlight theme</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(Object.keys(HIGHLIGHT_THEMES) as HighlightTheme[]).map((themeKey) => (
                      <button
                        key={themeKey}
                        type="button"
                        aria-pressed={settings.highlightTheme === themeKey}
                        onClick={() => updateSettings({ highlightTheme: themeKey })}
                        className={cn(
                          "rounded-md border px-2 py-1.5 font-medium transition-colors",
                          settings.highlightTheme === themeKey
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border text-muted-foreground hover:bg-muted"
                        )}
                      >
                        {HIGHLIGHT_THEMES[themeKey].label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Auto-scroll to active line</span>
                  <input
                    type="checkbox"
                    checked={settings.autoScroll}
                    onChange={(e) => updateSettings({ autoScroll: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>

                <div className="flex items-center justify-between gap-2">
                  <span>Code & diffs</span>
                  <div className="inline-flex rounded border border-border p-0.5 text-[11px]">
                    {(
                      [
                        { id: "pause", label: "Pause" },
                        { id: "skip", label: "Skip" },
                        { id: "read", label: "Read" },
                      ] as const satisfies ReadonlyArray<{ id: CodeBlockMode; label: string }>
                    ).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() =>
                          updateSettings({
                            codeBlockMode: option.id,
                            skipCodeBlocks: option.id === "skip",
                          })
                        }
                        aria-pressed={settings.codeBlockMode === option.id}
                        className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                          settings.codeBlockMode === option.id
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Pause on diagrams & visuals</span>
                  <input
                    type="checkbox"
                    checked={settings.pauseOnDiagrams}
                    onChange={(e) => updateSettings({ pauseOnDiagrams: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Pause on exercises</span>
                  <input
                    type="checkbox"
                    checked={settings.pauseOnExercises}
                    onChange={(e) => updateSettings({ pauseOnExercises: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Read inline quiz options</span>
                  <input
                    type="checkbox"
                    checked={settings.readInlineQuizChoices}
                    onChange={(e) => updateSettings({ readInlineQuizChoices: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Read &ldquo;Go deeper&rdquo; sections</span>
                  <input
                    type="checkbox"
                    checked={settings.readGoDeeper}
                    onChange={(e) => updateSettings({ readGoDeeper: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Auto-speak Tutor answers</span>
                  <input
                    type="checkbox"
                    checked={settings.autoSpeakAnswers}
                    onChange={(e) => updateSettings({ autoSpeakAnswers: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>

                {settings.guidedMode ? (
                  <details
                    open={!ask.available}
                    className="space-y-2 border-t border-border pt-2"
                  >
                    <summary className="cursor-pointer font-medium text-foreground">
                      Guided pause options
                    </summary>
                    <div className="pt-1.5">
                      <GuidedModeSettingsFields />
                    </div>
                  </details>
                ) : null}

                {ask.available ? (
                  <div className="border-t border-border pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        setView("settings");
                        openWindow();
                      }}
                      className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-center font-medium text-foreground hover:bg-muted"
                    >
                      Open full Tutor settings
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => {
            stop();
            setBarOpen(false);
          }}
          aria-label="Close read-aloud player"
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
