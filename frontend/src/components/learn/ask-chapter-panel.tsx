"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  CornerDownRight,
  Eye,
  HandHelping,
  HelpCircle,
  History,
  Lightbulb,
  Loader2,
  PhoneCall,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import { GuidedModeSettingsFields } from "@/components/learn/guided-mode-settings";
import { PracticeQuizPanel } from "@/components/learn/practice-quiz-panel";
import { SafeMarkdown } from "@/components/learn/safe-markdown";
import { TutorDiagramCard } from "@/components/learn/tutor-diagram-card";
import { TutorPersonalizationSettings } from "@/components/learn/tutor-personalization-settings";
import { VOICE_PREVIEW_SNIPPET_ID, VoiceSelectorField } from "@/components/learn/voice-selector-field";
import { VoiceTeachBackCard } from "@/components/learn/voice-teach-back-card";
import { toast } from "@/components/ui/app-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { VoiceAiWidget } from "@/components/voice/VoiceAiWidget";
import { AnswerFeedback } from "@/components/learn/answer-feedback";
import { OWN_KEY_SETTINGS_HREF, QUESTION_MAX, isAskable, remainingLabel, retentionNotice, showCounter } from "@/lib/chapter-question";
import { markdownToPlainText } from "@/lib/safe-markdown";
import { saveTutorNoteToChapter } from "@/lib/save-tutor-note";
import { formatRelativeChatTime, type TutorTimelineItem } from "@/lib/tutor-timeline";
import { cn } from "@/lib/utils";
import type { ChapterAskDepth, ChapterAskStyle } from "@/shared/api/chapters";
import { displayTutorQuestion } from "@/lib/read-aloud/prompts";

const DEPTH_OPTIONS: ReadonlyArray<{ id: ChapterAskDepth; label: string; hint: string }> = [
  { id: "simple", label: "Simple", hint: "Plain everyday English with a short concrete analogy." },
  { id: "standard", label: "Standard", hint: "Balanced intuition and the core technical mechanism." },
  { id: "deep", label: "Deep", hint: "Senior-level mechanisms, failure modes, and tradeoffs." },
];

/** Minimal icon controls (`History` + `Call` + `Settings`) placed beside `Close` in the AI Tutor header. */
export function TutorHeaderIcons() {
  const { ask, view, savedChats, toggleHistory, toggleCall, toggleSettings } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  if (!ask.available) return null;

  const settingsHighlight = Boolean(readAloud?.settings.guidedMode);

  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          toggleHistory();
        }}
        aria-pressed={view === "history"}
        aria-label={view === "history" ? "Back to Tutor chat" : "Chat history"}
        title={view === "history" ? "Back to Tutor chat" : "Chat history"}
        className={cn(
          "relative grid size-8 place-items-center rounded-md border transition-colors outline-none focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus",
          view === "history"
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
        )}
      >
        <History className="size-4" aria-hidden />
        {savedChats.length > 0 && view !== "history" ? (
          <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
        ) : null}
      </button>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          toggleCall();
        }}
        aria-pressed={view === "call"}
        aria-label={view === "call" ? "Back to Tutor chat" : "Start live voice call"}
        title={view === "call" ? "Back to Tutor chat" : "Live voice call"}
        className={cn(
          "grid size-8 place-items-center rounded-md border transition-colors outline-none focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus",
          view === "call"
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
        )}
      >
        <PhoneCall className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          toggleSettings();
        }}
        aria-pressed={view === "settings"}
        aria-label={view === "settings" ? "Back to Tutor chat" : "Tutor and guided settings"}
        title={view === "settings" ? "Back to Tutor chat" : "Tutor settings"}
        className={cn(
          "relative grid size-8 place-items-center rounded-md border transition-colors outline-none focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus",
          view === "settings"
            ? "border-primary bg-primary/15 text-foreground"
            : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
        )}
      >
        <Settings className="size-4" aria-hidden />
        {settingsHighlight && view !== "settings" ? (
          <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
        ) : null}
      </button>
    </div>
  );
}

/**
 * Unified AI Tutor workspace:
 * - Chronological chat timeline (`view === "chat"`)
 * - Per-chapter persisted Chat History (`view === "history"`)
 * - Live Voice Call view (`view === "call"`)
 * - Consolidated Tutor & Guided Mode Settings view (`view === "settings"`)
 */
export function AskChapterBody({
  className,
  layout = "inline",
}: {
  className?: string;
  layout?: "sidebar" | "inline";
}) {
  const {
    chapterId,
    ask: chapter,
    diagram,
    view,
    setView,
    savedChats,
    activeChatId,
    startNewChat,
    selectSavedChat,
    deleteSavedChat,
    clearAllHistory,
    timeline,
    dismissTimelineItem,
    clearTimeline,
    sendAsk,
    triggerQuiz,
    openLiveCall,
    voiceMode,
    setVoiceMode,
    voiceTopic,
  } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  const router = useRouter();
  const ids = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedQaId, setSavedQaId] = useState<string | null>(null);
  const [savingQaId, setSavingQaId] = useState<string | null>(null);

  const {
    status,
    question,
    setQuestion,
    asked,
    answer,
    error,
    asking,
    followUp,
    setFollowUp,
    starters,
    locked,
    finished,
    depth,
    setDepth,
  } = chapter;

  const submitQuestion = useCallback(
    (
      text: string,
      options?: {
        style?: ChapterAskStyle;
        depth?: ChapterAskDepth;
        previous?: { question: string; answer: string } | null;
      }
    ) => {
      readAloud?.pauseForTutor();
      void sendAsk(text, options);
    },
    [readAloud, sendAsk]
  );

  // Keep the latest timeline item scrolled into view while in chat.
  useEffect(() => {
    if (view !== "chat" || timeline.length === 0) return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [timeline.length, view]);

  if (!status) return null;

  const questionId = `${ids}-question`;
  const counterNear = question.length >= QUESTION_MAX - 20;
  const live = asking
    ? "Working on your answer."
    : (error ?? (finished ? `Answer: ${markdownToPlainText(answer)}` : ""));

  const persistTutorNote = async (
    quote: string,
    note: string,
    successMessage: string
  ): Promise<boolean> => {
    const res = await saveTutorNoteToChapter({ chapterId, quote, note });
    if (!res.ok) {
      toast(res.error, "error");
      return false;
    }
    toast(successMessage, "success");
    router.refresh();
    return true;
  };

  const handleCopyQa = async (itemId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(markdownToPlainText(text));
      setCopiedId(itemId);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === itemId ? null : curr));
      }, 2000);
    } catch {
      toast("Copy did not work here. Select the answer and copy it by hand.", "error");
    }
  };

  const handleSaveQaNote = async (
    item: Extract<TutorTimelineItem, { kind: "qa" }>
  ) => {
    if (!item.answer || savingQaId) return;
    setSavingQaId(item.id);
    try {
      const quote = readAloud?.state.activeSentenceText.trim() || item.question;
      const noteBody = `Q: ${displayTutorQuestion(item.question)}\n\n${markdownToPlainText(item.answer)}`;
      if (await persistTutorNote(quote, noteBody, "Saved to your chapter notebook.")) {
        setSavedQaId(item.id);
        window.setTimeout(() => {
          setSavedQaId((curr) => (curr === item.id ? null : curr));
        }, 2000);
      }
    } finally {
      setSavingQaId(null);
    }
  };

  const handleSaveDiagramNote = async (_diagram: unknown, noteText: string): Promise<boolean> => {
    const quote =
      readAloud?.state.activeSentenceText.trim() ||
      readAloud?.state.activeSectionHeading.trim() ||
      asked ||
      "Chapter diagram";
    return persistTutorNote(quote, noteText, "Diagram saved to your chapter notebook.");
  };

  const autoPauseNotice =
    readAloud?.enabled &&
    readAloud.tutorPausedAt !== null &&
    readAloud.state.status === "paused" ? (
      <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-secondary/70 px-3 py-2 text-xs text-foreground">
        <span>Paused reading at sentence #{readAloud.tutorPausedAt + 1}</span>
        <Button type="button" size="sm" variant="ghost" onClick={readAloud.resume} className="h-7 px-2 text-xs">
          <Play className="size-3" aria-hidden />
          Resume
        </Button>
      </div>
    ) : null;

  if (view === "history") {
    return (
      <div
        className={cn(
          layout === "sidebar" ? "flex h-full min-h-0 flex-col overflow-y-auto px-4 py-3" : "space-y-4",
          className
        )}
      >
        <div className="flex items-center justify-between gap-2 pb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Chat history
          </span>
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" size="sm" onClick={startNewChat} className="h-7 px-2 text-xs">
              <Plus className="size-3.5" aria-hidden />
              New chat
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setView("chat")} className="h-7 px-2 text-xs">
              <ArrowLeft className="size-3.5" aria-hidden />
              Back
            </Button>
          </div>
        </div>

        {savedChats.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-border bg-secondary/40 p-4 text-center text-xs text-muted-foreground">
            <p>No saved chats for this chapter yet. Ask a question to start one.</p>
            <Button type="button" size="sm" onClick={() => setView("chat")}>
              Start chatting
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {savedChats.map((saved) => {
              const isCurrent = saved.id === activeChatId && timeline.length > 0;
              return (
                <div
                  key={saved.id}
                  className={cn(
                    "group flex items-start gap-2 rounded-lg border p-2.5 transition-colors",
                    isCurrent
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background hover:bg-muted/60"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => selectSavedChat(saved.id)}
                    className="min-w-0 flex-1 text-left outline-none focus-visible:underline"
                  >
                    <p className="line-clamp-2 text-xs font-semibold text-foreground">
                      {saved.title}
                    </p>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>
                        {saved.turns.length} {saved.turns.length === 1 ? "turn" : "turns"}
                      </span>
                      <span>·</span>
                      <span>{formatRelativeChatTime(saved.updatedAt)}</span>
                      {isCurrent ? (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                          Current
                        </span>
                      ) : null}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      deleteSavedChat(saved.id);
                    }}
                    aria-label={`Delete chat: ${saved.title}`}
                    title="Delete chat"
                    className="grid size-7 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                </div>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
              {timeline.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    clearTimeline();
                    setView("chat");
                  }}
                  className="text-xs text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                  Clear current chat
                </Button>
              ) : (
                <span />
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearAllHistory}
                className="text-xs text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3.5" aria-hidden />
                Clear all history
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (view === "settings") {
    const activeDepthMeta = DEPTH_OPTIONS.find((opt) => opt.id === depth) ?? DEPTH_OPTIONS[1];
    const cloudDisabled = readAloud?.cloudVoiceAvailable === false;
    const effectiveEngine = cloudDisabled ? "browser" : readAloud?.settings.engine ?? "browser";

    return (
      <div
        className={cn(
          layout === "sidebar" ? "flex h-full min-h-0 flex-col overflow-y-auto px-4 py-3" : "space-y-4",
          className
        )}
      >
        <div className="flex items-center justify-between gap-2 pb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Tutor settings
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setView("chat")}>
            <ArrowLeft className="size-3.5" aria-hidden />
            Back to chat
          </Button>
        </div>

        <div className="space-y-4 text-xs">
          <section aria-label="Tutor style" className="space-y-2.5 rounded-lg border border-border bg-secondary/20 p-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Tutor style
            </h3>

            <div className="space-y-1.5">
              <p className="font-medium text-foreground">Explanation depth</p>
              <div
                role="group"
                aria-label="Explanation depth"
                className="grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1"
              >
                {DEPTH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDepth(opt.id)}
                    aria-pressed={depth === opt.id}
                    className={cn(
                      "rounded px-2 py-1.5 text-xs font-semibold transition-colors",
                      depth === opt.id
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">{activeDepthMeta.hint}</p>
            </div>
          </section>

          {readAloud?.enabled ? (
            <section aria-label="Reading and pauses" className="space-y-2.5 rounded-lg border border-border bg-secondary/20 p-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Reading &amp; pauses
              </h3>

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
                        onClick={() => {
                          readAloud.stopSnippet(VOICE_PREVIEW_SNIPPET_ID);
                          readAloud.updateSettings({ engine: id });
                        }}
                        className={cn(
                          "rounded-md border px-2 py-1.5 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                          effectiveEngine === id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background hover:bg-muted"
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <VoiceSelectorField />

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-2">
                <span>
                  <span className="block font-semibold text-foreground">Auto-read answers</span>
                  <span className="block text-[11px] text-muted-foreground">
                    Speak completed Tutor answers and checkpoint cues aloud
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={readAloud.settings.autoSpeakAnswers}
                  onChange={(event) =>
                    readAloud.updateSettings({ autoSpeakAnswers: event.target.checked })
                  }
                  className="size-4 shrink-0 accent-primary"
                />
              </label>

              <div className="rounded-md border border-border bg-background/70 p-2.5">
                <GuidedModeSettingsFields showMasterToggle />
              </div>
            </section>
          ) : null}

          <section aria-label="Personalization" className="space-y-2.5 rounded-lg border border-border bg-secondary/20 p-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Personalization
            </h3>
            <TutorPersonalizationSettings depth={depth} onChangeDepth={setDepth} />
          </section>
        </div>
      </div>
    );
  }

  if (view === "call") {
    return (
      <div
        className={cn(
          layout === "sidebar" ? "flex h-full min-h-0 flex-col overflow-y-auto px-4 py-3" : "space-y-3",
          className
        )}
      >
        <div className="flex items-center justify-between gap-2 pb-2">
          <div role="group" aria-label="Voice study mode" className="flex flex-1 gap-1.5">
            <button
              type="button"
              onClick={() => setVoiceMode("learn-new")}
              aria-pressed={voiceMode === "learn-new"}
              className={cn(
                "min-h-9 flex-1 rounded-md border px-2.5 text-xs font-bold uppercase tracking-wider transition-colors",
                voiceMode === "learn-new"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:border-foreground"
              )}
            >
              Learn new
            </button>
            <button
              type="button"
              onClick={() => setVoiceMode("recall")}
              aria-pressed={voiceMode === "recall"}
              className={cn(
                "min-h-9 flex-1 rounded-md border px-2.5 text-xs font-bold uppercase tracking-wider transition-colors",
                voiceMode === "recall"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:border-foreground"
              )}
            >
              Recall drill
            </button>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => setView("chat")}>
            <ArrowLeft className="size-3.5" aria-hidden />
            Chat
          </Button>
        </div>

        <VoiceAiWidget
          mode={voiceMode}
          variant="drawer"
          chapterId={chapterId}
          topic={voiceTopic ?? undefined}
          title={
            voiceTopic
              ? voiceMode === "recall"
                ? `Recall: ${voiceTopic}`
                : `Discuss: ${voiceTopic}`
              : voiceMode === "recall"
                ? "Recall this chapter from memory"
                : "Talk through this chapter"
          }
        />
      </div>
    );
  }

  const visibleStarters = starters.slice(0, 2);
  const latestQaId = [...timeline].reverse().find((item) => item.kind === "qa")?.id;

  const timelineContent = (
    <div className="space-y-4">
      {autoPauseNotice}

      {timeline.length === 0 ? (
        <div className="space-y-3 py-1">
          {visibleStarters.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Starter questions
              </p>
              <div role="group" aria-label="Starter questions" className="flex flex-wrap gap-2">
                {visibleStarters.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    disabled={locked}
                    onClick={() => submitQuestion(starter)}
                    className="min-h-8 rounded-full border border-border bg-secondary px-3 py-1.5 text-left text-xs font-medium text-secondary-foreground outline-none transition-colors hover:bg-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          {timeline.map((item) => {
            if (item.kind === "qa") {
              const speakId = `ask-${item.id}`;
              const isSpeaking = readAloud?.speakingSnippetId === speakId;
              const isDone = item.status === "done";
              return (
                <div key={item.id} className="space-y-1.5">
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground">
                      {displayTutorQuestion(item.question)}
                    </div>
                  </div>
                  <div
                    className="rounded-lg bg-secondary px-4 py-3"
                    aria-busy={item.status === "streaming"}
                  >
                    {item.answer ? (
                      <SafeMarkdown source={item.answer} />
                    ) : item.error ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p role="alert" className="text-sm text-destructive">
                          {item.error}
                        </p>
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => {
                            // Replace the failed exchange instead of stacking a second copy under it.
                            dismissTimelineItem(item.id);
                            submitQuestion(item.question, { style: item.style, previous: null });
                          }}
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
                        >
                          <RotateCcw className="size-3" aria-hidden />
                          Try again
                        </button>
                      </div>
                    ) : (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                        Reading the chapter...
                      </p>
                    )}
                    {item.answer && item.error ? (
                      <p role="alert" className="mt-2 text-sm text-destructive">
                        {item.error}
                      </p>
                    ) : null}
                  </div>
                  {isDone ? (
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCopyQa(item.id, item.answer)}
                        className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        {copiedId === item.id ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
                        <span>{copiedId === item.id ? "Copied" : "Copy"}</span>
                      </button>
                      {readAloud?.enabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (isSpeaking) readAloud.stopSnippet();
                            else readAloud.speakSnippet(markdownToPlainText(item.answer), speakId);
                          }}
                          className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {isSpeaking ? <Square className="size-3" aria-hidden /> : <Volume2 className="size-3" aria-hidden />}
                          <span>{isSpeaking ? "Stop" : "Listen"}</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={savingQaId === item.id}
                        onClick={() => void handleSaveQaNote(item)}
                        className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                      >
                        {savedQaId === item.id ? <Check className="size-3" aria-hidden /> : <Bookmark className="size-3" aria-hidden />}
                        <span>{savedQaId === item.id ? "Saved" : "Save"}</span>
                      </button>
                      {item.style === "socratic" ? (
                        <>
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() =>
                              submitQuestion(
                                "Give me the next closer hint without revealing the full answer yet.",
                                {
                                  style: "socratic",
                                  previous: { question: item.question, answer: item.answer },
                                }
                              )
                            }
                            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                          >
                            <Lightbulb className="size-3" aria-hidden />
                            <span>Next hint</span>
                          </button>
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() =>
                              submitQuestion("Please reveal the full clear explanation now.", {
                                style: "direct",
                                previous: { question: item.question, answer: item.answer },
                              })
                            }
                            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                          >
                            <Eye className="size-3" aria-hidden />
                            <span>Full answer</span>
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setFollowUp({
                            question: item.question,
                            answer: item.answer,
                            ...(item.id === latestQaId && chapter.questionId ? { id: chapter.questionId } : {}),
                          });
                          box.current?.focus();
                        }}
                        className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <CornerDownRight className="size-3" aria-hidden />
                        <span>Follow-up</span>
                      </button>
                    </div>
                  ) : null}
                  {/* Optional: only for the latest answer, when the API gave it an id. Never required. */}
                  {isDone && finished && item.id === latestQaId && item.question === asked && chapter.questionId ? (
                    <AnswerFeedback key={chapter.questionId} chapter={chapter} />
                  ) : null}
                </div>
              );
            }

            if (item.kind === "quiz") {
              return (
                <div key={item.id} className="space-y-2.5 rounded-xl border border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <HelpCircle className="size-3.5 shrink-0 text-primary" aria-hidden />
                      <span className="text-xs font-bold text-foreground">Practice Quiz</span>
                      {item.focus ? (
                        <span className="truncate rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {item.focus}
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => dismissTimelineItem(item.id)}
                      aria-label="Dismiss quiz card"
                      className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </div>
                  <PracticeQuizPanel hideGenerator />
                </div>
              );
            }

            if (item.kind === "diagram") {
              return (
                <TutorDiagramCard
                  key={item.id}
                  diagram={diagram.diagram}
                  generating={diagram.generating}
                  error={diagram.error}
                  disabled={status.remaining <= 0}
                  onSwitchKind={(kind) => void diagram.generate({ kind })}
                  onSaveNote={handleSaveDiagramNote}
                  onDismiss={() => dismissTimelineItem(item.id)}
                />
              );
            }

            return (
              <div key={item.id} className="relative">
                <button
                  type="button"
                  onClick={() => dismissTimelineItem(item.id)}
                  aria-label="Dismiss voice teach-back"
                  className="absolute top-2.5 right-2.5 z-10 grid size-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
                <div className="[&>div>div:first-child]:pr-7">
                  <VoiceTeachBackCard
                    key={item.checkpoint.id}
                    chapterId={chapterId}
                    checkpoint={item.checkpoint}
                    onSwitchToQuiz={() => {
                      dismissTimelineItem(item.id);
                      void triggerQuiz(item.checkpoint.heading, 1);
                    }}
                    onOpenLiveVoice={() =>
                      openLiveCall({ mode: "recall", topic: item.checkpoint.heading })
                    }
                    onJumpToPassage={
                      readAloud ? () => readAloud.jumpToHeading(item.checkpoint.heading) : undefined
                    }
                  />
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      )}

      {/* Spoken once, when the answer is complete, so a screen reader is not interrupted by every streamed word. */}
      <div aria-live="polite" role="status" className="sr-only">
        {live}
      </div>
    </div>
  );

  const composer = (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submitQuestion(question);
      }}
      className={cn(
        "space-y-2.5",
        layout === "sidebar" ? "shrink-0 border-t border-border bg-card px-4 py-3" : "pt-2"
      )}
    >
      {followUp ? (
        <p className="flex items-start justify-between gap-2 rounded-md bg-secondary px-3 py-2 text-xs text-muted-foreground">
          <span className="min-w-0 break-words">Following up on: {displayTutorQuestion(followUp.question)}</span>
          <button
            type="button"
            onClick={() => setFollowUp(null)}
            aria-label="Stop following up"
            className="-my-1.5 -mr-1.5 grid size-8 shrink-0 place-items-center rounded-md hover:bg-accent"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </p>
      ) : null}

      {depth !== "standard" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setView("settings")}
            title="Explanation depth — click to adjust in Settings"
            className="inline-flex items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold capitalize text-foreground"
          >
            {depth}
          </button>
        </div>
      ) : null}

      <label htmlFor={questionId} className="sr-only">
        Ask AI Tutor about this chapter
      </label>
      <div className="flex items-end gap-2">
        <Textarea
          id={questionId}
          ref={box}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submitQuestion(question);
            }
          }}
          maxLength={QUESTION_MAX}
          rows={2}
          placeholder={followUp ? "Ask your follow-up..." : "Ask anything about this chapter..."}
          disabled={locked}
          className="min-h-14 flex-1 resize-none text-sm"
        />
        <Button type="submit" disabled={locked || !isAskable(question)} aria-busy={asking} className="h-10 shrink-0 px-4">
          {asking ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {asking ? "..." : "Ask"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {remainingLabel(status)}
          {status.remaining <= 0 && status.canUseOwnKey ? (
            <Link href={OWN_KEY_SETTINGS_HREF} className="ml-2 font-semibold text-foreground underline underline-offset-2">
              Use your own AI key
            </Link>
          ) : null}
          {showCounter(question.length) ? (
            <span className={cn("ml-2 tabular-nums", counterNear && "font-semibold text-destructive")}>
              {question.length}/{QUESTION_MAX}
            </span>
          ) : null}
        </span>
        <span>
          AI can be wrong · check the chapter
          {retentionNotice(status.retentionDays) ? ` ${retentionNotice(status.retentionDays)}` : null}
        </span>
      </div>
    </form>
  );

  if (layout === "sidebar") {
    return (
      <div className={cn("flex h-full min-h-0 flex-col", className)}>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {timelineContent}
        </div>
        {composer}
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)}>
      {timeline.length > 0 ? (
        <div className="max-h-[32rem] overflow-y-auto pr-1">{timelineContent}</div>
      ) : (
        timelineContent
      )}
      {composer}
    </div>
  );
}

/** The quiet way out of the AI panel: hands the learner to the mentor dialog. */
export function AskMentorLink({ className }: { className?: string }) {
  const { askMentor } = useAskChapter();
  return (
    <button
      type="button"
      onClick={askMentor}
      className={cn(
        "inline-flex min-h-9 items-center gap-2 rounded-md px-1 text-xs font-semibold text-muted-foreground underline underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
        className
      )}
    >
      <HandHelping className="size-3.5 shrink-0" aria-hidden />
      Still stuck? Ask a mentor
    </button>
  );
}

/**
 * Compact inline card below the chapter reusing the same unified AI Tutor state.
 * On desktop where the docked right sidebar is available, renders a single concise launcher
 * instead of duplicating a second full chat composer below the chapter.
 */
export function AskChapterPanel({ dockedDesktop = false }: { dockedDesktop?: boolean }) {
  const { ask: chapter, openWindow } = useAskChapter();
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const { status, available, outOfQuestions } = chapter;
  if (!available || !status) return null;

  if (dockedDesktop) {
    return (
      <section
        aria-label="AI Tutor"
        className="mt-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3.5 text-card-foreground sm:px-5"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-foreground">Questions about this chapter?</p>
            <p className="truncate text-xs text-muted-foreground">
              {outOfQuestions
                ? "Daily AI Tutor limit reached. Questions reset tomorrow."
                : "Ask the AI Tutor, check chat history, or take a quick quiz."}
            </p>
          </div>
        </div>
        <Button type="button" size="sm" onClick={(event) => openWindow(event.currentTarget)}>
          Open AI Tutor
        </Button>
      </section>
    );
  }

  return (
    <section
      aria-label="AI Tutor"
      className="mt-10 rounded-lg border border-border bg-card p-4 text-card-foreground sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex min-w-0 flex-1 items-center gap-4 rounded-md text-left outline-none focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Sparkles className="size-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold text-foreground">AI Tutor</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">
              {outOfQuestions
                ? "You have used today's questions. They come back tomorrow."
                : "Ask questions, review chat history, or practice by voice."}
            </span>
          </span>
          <ChevronDown
            className={cn(
              "size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
              open && "rotate-180"
            )}
            aria-hidden
          />
        </button>
        {open ? <TutorHeaderIcons /> : null}
      </div>

      {open ? (
        <div id={bodyId} className="mt-4 border-t border-border pt-4">
          <AskChapterBody layout="inline" />
          <AskMentorLink className="mt-2" />
        </div>
      ) : null}
    </section>
  );
}
