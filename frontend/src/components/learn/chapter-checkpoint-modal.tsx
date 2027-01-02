"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Bookmark,
  Check,
  Copy,
  Eye,
  GraduationCap,
  Lightbulb,
  Loader2,
  PanelRight,
  PartyPopper,
  Play,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "@/components/ui/app-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { ChapterEndSummaryView } from "@/components/learn/chapter-end-wrapup";
import { useChapterReadAloud } from "@/components/learn/chapter-read-aloud-context";
import { PracticeQuizPanel } from "@/components/learn/practice-quiz-panel";
import { SafeMarkdown } from "@/components/learn/safe-markdown";
import { TutorDiagramCard } from "@/components/learn/tutor-diagram-card";
import { VoiceTeachBackCard } from "@/components/learn/voice-teach-back-card";
import { QUESTION_MAX, isAskable, type QaTurn } from "@/lib/chapter-question";
import {
  buildChapterEndSummaryPrompt,
  buildCheckpointExplainPrompt,
  buildCheckpointSummaryPrompt,
  displayTutorQuestion,
} from "@/lib/read-aloud/prompts";
import { buildCheckpointPauseSpeech } from "@/lib/read-aloud/teacher-voice-script";
import type { GuidedCheckpointInfo } from "@/lib/read-aloud/types";
import { markdownToPlainText } from "@/lib/safe-markdown";
import { saveTutorNoteToChapter } from "@/lib/save-tutor-note";
import type { TutorView } from "@/lib/tutor-timeline";
import type { ChapterAskDepth, ChapterAskStyle } from "@/shared/api/chapters";
import type { VoiceStudyMode } from "@/components/learn/ask-chapter-context";

type ModalView = "explain" | "summarize" | "quiz" | "voice" | "diagram" | "live-call" | "pause-only";

interface CheckpointDispatchTarget {
  ask: { available: boolean };
  sendAsk: (
    prompt: string,
    options?: { style?: ChapterAskStyle; depth?: ChapterAskDepth; previous?: QaTurn | null }
  ) => Promise<void> | void;
  triggerQuiz: (focus?: string, count?: number) => Promise<void> | void;
  triggerDiagram: (opts?: { kind?: "auto"; focus?: string }) => Promise<void> | void;
  triggerTeachBack: (checkpoint: GuidedCheckpointInfo) => void;
  openLiveCall: (opts?: { mode?: VoiceStudyMode; topic?: string | null }) => void;
  openWindow: () => void;
  setView: (view: TutorView) => void;
}

function dispatchCheckpointAction(
  action: ModalView,
  checkpoint: GuidedCheckpointInfo,
  target: CheckpointDispatchTarget
) {
  if (!target.ask.available) return;
  switch (action) {
    case "explain":
      void target.sendAsk(buildCheckpointExplainPrompt(checkpoint.heading, checkpoint.excerpt), {
        previous: null,
      });
      break;
    case "summarize":
      void target.sendAsk(
        checkpoint.kind === "chapter-end"
          ? buildChapterEndSummaryPrompt(checkpoint.hasChapterRecap)
          : buildCheckpointSummaryPrompt(checkpoint.heading, checkpoint.excerpt),
        { previous: null }
      );
      break;
    case "quiz":
      void target.triggerQuiz(
        checkpoint.kind === "chapter-end" ? "" : checkpoint.heading,
        checkpoint.quizCount ?? 1
      );
      break;
    case "voice":
      if (checkpoint.displayMode === "sidepanel") {
        target.triggerTeachBack(checkpoint);
      }
      break;
    case "live-call":
      target.openLiveCall({ mode: "recall", topic: checkpoint.heading });
      target.openWindow();
      break;
    case "diagram":
      void target.triggerDiagram({ kind: "auto", focus: checkpoint.heading });
      break;
    case "pause-only":
      target.setView("chat");
      break;
  }
}

const KIND_LABELS: Record<GuidedCheckpointInfo["kind"], string> = {
  ai: "Smart Concept Checkpoint",
  section: "Section Checkpoint",
  paragraph: "Paragraph Checkpoint",
  "chapter-end": "Chapter Wrap-Up",
};

const ACTION_BADGE: Record<ModalView, string> = {
  explain: "Explain",
  summarize: "Summarize",
  quiz: "Quiz",
  voice: "Voice Teach-Back",
  diagram: "Diagram",
  "live-call": "Live Recall",
  "pause-only": "Wait & Ask",
};

/** Shared checkpoint quiz renderer handling limit, error/retry, loading, and interactive panel. */
function CheckpointQuizSlot({
  quizBelongsToCheckpoint,
  outOfQuestions,
  generating,
  error,
  loadingLabel,
  limitMessage,
  continueLabel,
  stepped = false,
  onRetry,
  onContinue,
  onAskWhy,
  onCompareVisually,
}: {
  quizBelongsToCheckpoint: boolean;
  outOfQuestions: boolean;
  generating: boolean;
  error: string | null;
  loadingLabel: string;
  limitMessage: string;
  continueLabel?: string;
  stepped?: boolean;
  onRetry: () => void;
  onContinue?: () => void;
  onAskWhy: (prompt: string) => void;
  onCompareVisually: (focusText: string) => void;
}) {
  if (!quizBelongsToCheckpoint && outOfQuestions) {
    return (
      <div className="space-y-3 text-sm text-muted-foreground">
        <p>{limitMessage}</p>
        {onContinue && continueLabel ? (
          <Button type="button" size="sm" onClick={onContinue}>
            {continueLabel}
            <ArrowRight className="size-4" aria-hidden />
          </Button>
        ) : null}
      </div>
    );
  }
  if (!quizBelongsToCheckpoint && !generating && error) {
    return (
      <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
        <p className="text-destructive">{error}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
          {onContinue && continueLabel ? (
            <Button type="button" size="sm" onClick={onContinue}>
              {continueLabel}
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
  if (!quizBelongsToCheckpoint) {
    return (
      <div className="rounded-lg bg-secondary px-4 py-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          {loadingLabel}
        </p>
      </div>
    );
  }
  return (
    <PracticeQuizPanel
      hideGenerator
      hideDisclaimer={stepped}
      stepped={stepped}
      onAskWhy={onAskWhy}
      onCompareVisually={onCompareVisually}
    />
  );
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), textarea:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Modal shell for checkpoint dialogs: moves focus to the title on open,
 * keeps Tab inside the dialog, returns focus to the element that had it
 * before the checkpoint paused reading, and dismisses on Escape or
 * backdrop click (the checkpoint is dismissible, same as the close button).
 */
function CheckpointDialogShell({
  description,
  onDismiss,
  children,
}: {
  description: string;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = backdropRef.current;
    const title = backdrop?.querySelector<HTMLElement>("#edorax-checkpoint-title");
    title?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onDismissRef.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      // Only take focus back if it is still inside the closing dialog (or
      // lost to <body>); if the learner moved on to the side panel or a
      // live call, that surface owns focus now.
      const active = document.activeElement;
      const focusStillInDialog =
        !active || active === document.body || backdrop?.contains(active);
      if (focusStillInDialog && previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

  const trapTab = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const root = backdropRef.current;
    if (!root) return;
    const focusable = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement
    );
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    const title = root.querySelector<HTMLElement>("#edorax-checkpoint-title");
    if (event.shiftKey && (active === first || active === title || !root.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !root.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      ref={backdropRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edorax-checkpoint-title"
      aria-describedby="edorax-checkpoint-description"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
      onKeyDown={trapTab}
    >
      <p id="edorax-checkpoint-description" className="sr-only">
        {description}
      </p>
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl">
        {children}
      </div>
    </div>
  );
}

function ChapterCheckpointDialog({ checkpoint }: { checkpoint: GuidedCheckpointInfo }) {
  const {
    chapterId,
    ask,
    practiceQuiz,
    diagram,
    sendAsk,
    triggerQuiz,
    triggerDiagram,
    triggerTeachBack,
    setView,
    openLiveCall,
    openWindow,
  } = useAskChapter();
  const readAloud = useChapterReadAloud();
  const readAloudRef = useRef(readAloud);
  useEffect(() => {
    readAloudRef.current = readAloud;
  }, [readAloud]);
  const router = useRouter();
  const [viewOverride, setViewOverride] = useState<ModalView | null>(null);
  const [hadLocalTurn, setHadLocalTurn] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    return () => {
      readAloudRef.current.stopSnippet("ckpt-");
      readAloudRef.current.stopSnippet("ask-");
    };
  }, []);

  const activeView: ModalView = viewOverride ?? checkpoint.resolvedAction;
  const expectedPrompt =
    activeView === "explain"
      ? buildCheckpointExplainPrompt(checkpoint.heading, checkpoint.excerpt)
      : activeView === "summarize"
        ? checkpoint.kind === "chapter-end"
          ? buildChapterEndSummaryPrompt(checkpoint.hasChapterRecap)
          : buildCheckpointSummaryPrompt(checkpoint.heading, checkpoint.excerpt)
        : null;
  const qaBelongsToCheckpoint =
    hadLocalTurn || (expectedPrompt !== null && ask.asked === expectedPrompt);
  const expectedQuizFocus = checkpoint.kind === "chapter-end" ? "" : checkpoint.heading.trim();
  const quizBelongsToCheckpoint =
    practiceQuiz.generating ||
    (practiceQuiz.questions.length > 0 && practiceQuiz.focus.trim() === expectedQuizFocus);

  const handleAction = (nextView: ModalView) => {
    readAloud.stopSnippet();
    setViewOverride(nextView);
    dispatchCheckpointAction(nextView, checkpoint, {
      ask,
      sendAsk,
      triggerQuiz,
      triggerDiagram,
      triggerTeachBack,
      openLiveCall,
      openWindow,
      setView,
    });
  };

  const handleSaveNote = async (quote: string, note: string, successMessage: string) => {
    const res = await saveTutorNoteToChapter({ chapterId, quote, note });
    if (!res.ok) {
      toast(res.error, "error");
      return false;
    }
    toast(successMessage, "success");
    router.refresh();
    return true;
  };

  const handleSaveQa = async () => {
    if (!ask.asked || !ask.answer || savingNote) return;
    setSavingNote(true);
    try {
      const ok = await handleSaveNote(
        checkpoint.excerpt.slice(0, 480) || ask.asked,
        `Q: ${displayTutorQuestion(ask.asked)}\n\n${markdownToPlainText(ask.answer)}`,
        "Saved to your chapter notebook."
      );
      if (ok) {
        setNoteSaved(true);
        window.setTimeout(() => setNoteSaved(false), 2000);
      }
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <CheckpointDialogShell
      description="Reading is paused for a checkpoint. Review this section, then continue reading when you are ready."
      onDismiss={readAloud.dismissCheckpoint}
    >
        <div className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <GraduationCap className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {KIND_LABELS[checkpoint.kind]}
              </span>
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-bold uppercase text-foreground">
                {ACTION_BADGE[activeView]}
              </span>
            </div>
            <h2 id="edorax-checkpoint-title" tabIndex={-1} className="truncate text-base font-bold text-foreground outline-none">
              {checkpoint.heading}
            </h2>
          </div>
          <button
            type="button"
            onClick={readAloud.dismissCheckpoint}
            aria-label="Close checkpoint"
            className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {activeView === "quiz" && ask.available ? (
            <CheckpointQuizSlot
              quizBelongsToCheckpoint={quizBelongsToCheckpoint}
              outOfQuestions={ask.outOfQuestions}
              generating={practiceQuiz.generating}
              error={practiceQuiz.error}
              loadingLabel="Writing quiz question..."
              limitMessage="You reached today's AI Tutor limit for this chapter. Click Continue Reading whenever you're ready."
              onRetry={() => void triggerQuiz(expectedQuizFocus, checkpoint.quizCount ?? 1)}
              onAskWhy={(prompt) => {
                readAloud.stopSnippet();
                setHadLocalTurn(true);
                setViewOverride("explain");
                void sendAsk(prompt, { style: "direct", previous: null });
              }}
              onCompareVisually={(focusText) => {
                readAloud.stopSnippet();
                setViewOverride("diagram");
                void triggerDiagram({ kind: "comparison", focus: focusText });
              }}
            />
          ) : activeView === "voice" && ask.available ? (
            <VoiceTeachBackCard
              key={checkpoint.id}
              chapterId={chapterId}
              checkpoint={checkpoint}
              onSwitchToQuiz={() => handleAction("quiz")}
              onOpenLiveVoice={() => {
                readAloud.dismissCheckpoint();
                openLiveCall({ mode: "recall", topic: checkpoint.heading });
                openWindow();
              }}
              onJumpToPassage={() => {
                readAloud.dismissCheckpoint();
                readAloud.jumpToHeading(checkpoint.heading);
              }}
            />
          ) : activeView === "diagram" && ask.available ? (
            <TutorDiagramCard
              diagram={diagram.diagram}
              generating={diagram.generating}
              error={diagram.error}
              disabled={(ask.status?.remaining ?? 0) <= 0}
              onSwitchKind={(kind) => void diagram.generate({ kind })}
              onSaveNote={(_d, noteText) =>
                handleSaveNote(checkpoint.heading, noteText, "Diagram saved to your chapter notebook.")
              }
              onDismiss={() => setViewOverride("pause-only")}
            />
          ) : (activeView === "explain" || activeView === "summarize") && ask.available ? (
            <div className="space-y-3">
              {qaBelongsToCheckpoint && (ask.asked || ask.asking) ? (
                <div className="space-y-2">
                  {ask.answer || ask.asking ? (
                    <div className="rounded-lg bg-secondary px-4 py-3" aria-busy={ask.asking}>
                      {ask.answer ? (
                        <SafeMarkdown source={ask.answer} />
                      ) : (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                          Preparing section check-in...
                        </p>
                      )}
                    </div>
                  ) : null}
                  {ask.error ? <p className="text-sm text-destructive">{ask.error}</p> : null}
                  {ask.finished ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Button type="button" variant="ghost" size="sm" onClick={ask.copyAnswer}>
                        {ask.copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                        {ask.copied ? "Copied" : "Copy"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (readAloud.speakingSnippetId === `ckpt-ans-${ask.asked}`) readAloud.stopSnippet();
                          else readAloud.speakSnippet(markdownToPlainText(ask.answer), `ckpt-ans-${ask.asked}`);
                        }}
                      >
                        {readAloud.speakingSnippetId === `ckpt-ans-${ask.asked}` ? <Square aria-hidden /> : <Volume2 aria-hidden />}
                        {readAloud.speakingSnippetId === `ckpt-ans-${ask.asked}` ? "Stop listening" : "Listen"}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" disabled={savingNote} onClick={() => void handleSaveQa()}>
                        {noteSaved ? <Check aria-hidden /> : <Bookmark aria-hidden />}
                        {noteSaved ? "Saved" : "Save note"}
                      </Button>
                      {ask.lastAskStyle === "socratic" ? (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={ask.locked}
                            onClick={() => {
                              setHadLocalTurn(true);
                              void sendAsk("Give me the next closer hint without revealing the full answer yet.", {
                                style: "socratic",
                                previous: { question: ask.asked!, answer: ask.answer },
                              });
                            }}
                          >
                            <Lightbulb aria-hidden />
                            Next hint
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={ask.locked}
                            onClick={() => {
                              setHadLocalTurn(true);
                              void sendAsk("Please reveal the full clear explanation now.", {
                                style: "direct",
                                previous: { question: ask.asked!, answer: ask.answer },
                              });
                            }}
                          >
                            <Eye aria-hidden />
                            Full answer
                          </Button>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : ask.outOfQuestions ? (
                <p className="text-sm text-muted-foreground">
                  You reached today&apos;s AI Tutor limit for this chapter. Click Continue Reading whenever
                  you&apos;re ready.
                </p>
              ) : (
                <div className="rounded-lg bg-secondary px-4 py-3">
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                    Preparing section check-in...
                  </p>
                </div>
              )}

              {ask.available ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!isAskable(ask.question) || ask.locked) return;
                    setHadLocalTurn(true);
                    void sendAsk(ask.question, {
                      previous:
                        qaBelongsToCheckpoint && ask.asked && ask.answer
                          ? { question: ask.asked, answer: ask.answer }
                          : null,
                    });
                  }}
                  className="space-y-2 border-t border-border pt-3"
                >
                  <Textarea
                    rows={2}
                    maxLength={QUESTION_MAX}
                    value={ask.question}
                    onChange={(event) => ask.setQuestion(event.target.value)}
                    disabled={ask.locked}
                    placeholder="Ask a follow-up question about this section..."
                  />
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={ask.locked || !isAskable(ask.question)}>
                      Ask Tutor
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              {checkpoint.excerpt ? (
                <blockquote className="rounded-lg border border-border bg-secondary/60 px-4 py-3 text-sm leading-relaxed text-foreground">
                  {checkpoint.excerpt}
                </blockquote>
              ) : null}
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (readAloud.speakingSnippetId === `ckpt-cue-${checkpoint.id}`) readAloud.stopSnippet();
                    else
                      readAloud.speakSnippet(
                        buildCheckpointPauseSpeech(checkpoint.heading, checkpoint.kind === "chapter-end"),
                        `ckpt-cue-${checkpoint.id}`
                      );
                  }}
                >
                  {readAloud.speakingSnippetId === `ckpt-cue-${checkpoint.id}` ? (
                    <Square className="size-3.5" aria-hidden />
                  ) : (
                    <Volume2 className="size-3.5" aria-hidden />
                  )}
                  {readAloud.speakingSnippetId === `ckpt-cue-${checkpoint.id}` ? "Stop" : "Listen"}
                </Button>
              </div>
              {ask.available ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!isAskable(ask.question) || ask.locked) return;
                    setHadLocalTurn(true);
                    setViewOverride("explain");
                    void sendAsk(ask.question, { previous: null });
                  }}
                  className="space-y-2"
                >
                  <Textarea
                    rows={2}
                    maxLength={QUESTION_MAX}
                    value={ask.question}
                    onChange={(event) => ask.setQuestion(event.target.value)}
                    disabled={ask.locked}
                    placeholder="Ask anything about this section..."
                  />
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={ask.locked || !isAskable(ask.question)}>
                      Ask Tutor
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Paused at your checkpoint. Click Continue Reading whenever you are ready.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-5 py-3">
          {ask.available ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                if (activeView === "voice") {
                  triggerTeachBack(checkpoint);
                }
                readAloud.dismissCheckpoint();
                openWindow();
              }}
            >
              <PanelRight className="size-4" aria-hidden />
              Open in Side Panel
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" onClick={readAloud.resume}>
            <Play className="size-4" aria-hidden />
            {checkpoint.kind === "chapter-end" ? "Finish" : "Continue Reading"}
          </Button>
        </div>
    </CheckpointDialogShell>
  );
}

/**
 * Listens for Guided Mode checkpoints from Read-Aloud, dispatches automatic actions
 * (Explain, Quiz, Voice Teach-Back, Summarize, or Wait), and renders the centered modal
 * when "Centered modal on the page" is active.
 */
export function ChapterCheckpointModal() {
  const {
    ask,
    sendAsk,
    triggerQuiz,
    triggerDiagram,
    triggerTeachBack,
    view,
    setView,
    openLiveCall,
    windowOpen,
    openWindow,
  } = useAskChapter();
  const readAloud = useChapterReadAloud();
  const mountedInitRef = useRef(false);
  const lastAutoSpokenQaRef = useRef("");
  const prevWindowOpenRef = useRef(windowOpen);
  const prevViewRef = useRef(view);
  const prevAskingRef = useRef(ask.asking);
  const chapterEndStageRef = useRef<"checkin" | "summary">("checkin");
  const checkpoint = readAloud.state.pausedForCheckpoint;

  const latestRef = useRef({
    ask,
    sendAsk,
    triggerQuiz,
    triggerDiagram,
    triggerTeachBack,
    openLiveCall,
    setView,
    openWindow,
  });
  useEffect(() => {
    latestRef.current = {
      ask,
      sendAsk,
      triggerQuiz,
      triggerDiagram,
      triggerTeachBack,
      openLiveCall,
      setView,
      openWindow,
    };
  }, [ask, sendAsk, triggerQuiz, triggerDiagram, triggerTeachBack, openLiveCall, setView, openWindow]);

  useEffect(() => {
    chapterEndStageRef.current = "checkin";
  }, [checkpoint?.id]);

  // Stop stale snippet playback when closing the Side Panel, switching tabs away from Chat, or asking a new question.
  useEffect(() => {
    const wasOpen = prevWindowOpenRef.current;
    prevWindowOpenRef.current = windowOpen;
    if (wasOpen && !windowOpen && (!checkpoint || checkpoint.displayMode !== "modal")) {
      readAloud.stopSnippet();
    }
  }, [checkpoint, readAloud, windowOpen]);

  useEffect(() => {
    const prevView = prevViewRef.current;
    prevViewRef.current = view;
    if (prevView === "chat" && view !== "chat") {
      readAloud.stopSnippet();
    }
  }, [readAloud, view]);

  useEffect(() => {
    const wasAsking = prevAskingRef.current;
    prevAskingRef.current = ask.asking;
    if (!wasAsking && ask.asking) {
      readAloud.stopSnippet("ask-");
      readAloud.stopSnippet("ckpt-ans-");
    }
  }, [ask.asking, readAloud]);

  // Auto-speak completed Tutor Q&A answers once when currently visible on screen.
  useEffect(() => {
    if (!mountedInitRef.current) {
      mountedInitRef.current = true;
      if (ask.finished && ask.asked && ask.answer) {
        lastAutoSpokenQaRef.current = `${ask.asked}::${ask.answer}`;
      }
      return;
    }
    if (!ask.finished || !ask.asked || !ask.answer) return;
    const signature = `${ask.asked}::${ask.answer}`;
    if (lastAutoSpokenQaRef.current === signature) return;
    lastAutoSpokenQaRef.current = signature;

    const modalShowsQa = Boolean(
      checkpoint &&
        checkpoint.displayMode === "modal" &&
        !(checkpoint.kind === "chapter-end" && chapterEndStageRef.current === "summary")
    );
    const sidebarShowsQa = windowOpen && view === "chat";
    if (
      !readAloud.enabled ||
      !readAloud.settings.autoSpeakAnswers ||
      readAloud.state.status === "playing" ||
      ask.error ||
      (!modalShowsQa && !sidebarShowsQa)
    ) {
      return;
    }
    readAloud.speakSnippet(markdownToPlainText(ask.answer), `ask-${ask.asked}`);
  }, [ask.answer, ask.asked, ask.error, ask.finished, checkpoint, readAloud, view, windowOpen]);

  useEffect(() => {
    return readAloud.subscribeCheckpoint((ckpt) => {
      const ctx = latestRef.current;
      if (ckpt.displayMode === "sidepanel") {
        ctx.openWindow();
      }
      if (ckpt.resolvedAction === "pause-only" && readAloud.settings.autoSpeakAnswers) {
        readAloud.speakSnippet(
          buildCheckpointPauseSpeech(ckpt.heading, ckpt.kind === "chapter-end"),
          `ckpt-cue-${ckpt.id}`
        );
      }
      dispatchCheckpointAction(ckpt.resolvedAction, ckpt, ctx);
    });
  }, [readAloud]);

  if (
    !readAloud.enabled ||
    !checkpoint ||
    checkpoint.displayMode !== "modal" ||
    checkpoint.resolvedAction === "live-call"
  ) {
    return null;
  }

  return (
    <ChapterEndDialogWrapper
      checkpoint={checkpoint}
      hasSummaryOrCheck={checkpoint.kind === "chapter-end"}
      onChapterEndStageChange={(nextStage) => {
        chapterEndStageRef.current = nextStage;
      }}
    />
  );
}

function ChapterEndDialogWrapper({
  checkpoint,
  hasSummaryOrCheck,
  onChapterEndStageChange,
}: {
  checkpoint: GuidedCheckpointInfo;
  hasSummaryOrCheck: boolean;
  onChapterEndStageChange: (stage: "checkin" | "summary") => void;
}) {
  if (!hasSummaryOrCheck) {
    return <ChapterCheckpointDialog key={checkpoint.id} checkpoint={checkpoint} />;
  }
  return (
    <ChapterEndDialog
      key={checkpoint.id}
      checkpoint={checkpoint}
      onStageChange={onChapterEndStageChange}
    />
  );
}

/**
 * Clean 2-step Chapter-End Wrap-Up modal:
 * Step 1 runs the optional chapter-end check-in (1 question at a time for quizzes), then
 * Step 2 celebrates and advances in-place without opening a second stacked dialog.
 */
function ChapterEndDialog({
  checkpoint,
  onStageChange,
}: {
  checkpoint: GuidedCheckpointInfo;
  onStageChange: (stage: "checkin" | "summary") => void;
}) {
  const {
    chapterId,
    ask,
    practiceQuiz,
    diagram,
    sendAsk,
    triggerQuiz,
    triggerDiagram,
    triggerTeachBack,
    openLiveCall,
    openWindow,
  } = useAskChapter();
  const readAloud = useChapterReadAloud();
  const readAloudRef = useRef(readAloud);
  useEffect(() => {
    readAloudRef.current = readAloud;
  }, [readAloud]);
  const router = useRouter();
  const hasCheckIn = ask.available && checkpoint.resolvedAction !== "pause-only";
  const [stage, setStage] = useState<"checkin" | "summary">(hasCheckIn ? "checkin" : "summary");
  const [viewOverride, setViewOverride] = useState<ModalView | null>(null);
  const [hadLocalTurn, setHadLocalTurn] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  const goToSummary = () => {
    readAloud.stopSnippet();
    onStageChange("summary");
    setStage("summary");
  };

  const goToCheckin = () => {
    readAloud.stopSnippet();
    onStageChange("checkin");
    setStage("checkin");
  };

  useEffect(() => {
    onStageChange(hasCheckIn ? "checkin" : "summary");
    return () => {
      readAloudRef.current.stopSnippet("ckpt-");
      readAloudRef.current.stopSnippet("ask-");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCheckIn]);

  const activeView: ModalView = viewOverride ?? checkpoint.resolvedAction;
  const expectedPrompt = buildChapterEndSummaryPrompt(checkpoint.hasChapterRecap);
  const qaBelongsToCheckpoint =
    hadLocalTurn || (activeView === "summarize" && ask.asked === expectedPrompt);
  const quizBelongsToCheckpoint =
    practiceQuiz.generating ||
    (practiceQuiz.questions.length > 0 && practiceQuiz.focus.trim() === "");
  // Done once the learner finished the review quiz or a Tutor exchange, whichever view they moved
  // to afterwards (for example "Ask why" or "Compare visually" after the quiz).
  const checkInCompleted =
    (Boolean(practiceQuiz.result) && quizBelongsToCheckpoint) ||
    (qaBelongsToCheckpoint && ask.finished && Boolean(ask.answer));

  const handleSaveQa = async () => {
    if (!ask.asked || !ask.answer || savingNote) return;
    setSavingNote(true);
    try {
      const res = await saveTutorNoteToChapter({
        chapterId,
        quote: checkpoint.excerpt.slice(0, 480) || ask.asked,
        note: `Q: ${displayTutorQuestion(ask.asked)}\n\n${markdownToPlainText(ask.answer)}`,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast("Saved to your chapter notebook.", "success");
      router.refresh();
      setNoteSaved(true);
      window.setTimeout(() => setNoteSaved(false), 2000);
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <CheckpointDialogShell
      description="Reading is paused at the end of the chapter. Finish the wrap-up, then continue when you are ready."
      onDismiss={readAloud.dismissCheckpoint}
    >
        <div className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            {stage === "summary" ? (
              <PartyPopper className="size-4" aria-hidden />
            ) : (
              <GraduationCap className="size-4" aria-hidden />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {stage === "summary"
                  ? "Chapter Wrap-Up"
                  : `Step 1 of 2 · ${ACTION_BADGE[activeView]}`}
              </span>
            </div>
            <h2 id="edorax-checkpoint-title" tabIndex={-1} className="truncate text-base font-bold text-foreground outline-none">
              {checkpoint.heading}
            </h2>
          </div>
          <button
            type="button"
            onClick={readAloud.dismissCheckpoint}
            aria-label="Close checkpoint"
            className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {stage === "summary" ? (
            <ChapterEndSummaryView
              chapterTitle={checkpoint.heading}
              onBackToReview={hasCheckIn ? goToCheckin : undefined}
              onStayOnChapter={() => {
                readAloud.stop();
                readAloud.dismissCheckpoint();
              }}
            />
          ) : activeView === "quiz" && ask.available ? (
            <CheckpointQuizSlot
              quizBelongsToCheckpoint={quizBelongsToCheckpoint}
              outOfQuestions={ask.outOfQuestions}
              generating={practiceQuiz.generating}
              error={practiceQuiz.error}
              loadingLabel="Writing chapter review quiz..."
              limitMessage="You reached today's AI Tutor limit for this chapter."
              stepped
              onRetry={() => void triggerQuiz("", checkpoint.quizCount ?? 3)}
              onAskWhy={(prompt) => {
                readAloud.stopSnippet();
                setHadLocalTurn(true);
                setViewOverride("explain");
                void sendAsk(prompt, { style: "direct", previous: null });
              }}
              onCompareVisually={(focusText) => {
                readAloud.stopSnippet();
                setViewOverride("diagram");
                void triggerDiagram({ kind: "comparison", focus: focusText });
              }}
            />
          ) : activeView === "voice" && ask.available ? (
            <VoiceTeachBackCard
              key={checkpoint.id}
              chapterId={chapterId}
              checkpoint={checkpoint}
              onSwitchToQuiz={goToSummary}
              onOpenLiveVoice={() => {
                readAloud.dismissCheckpoint();
                openLiveCall({ mode: "recall", topic: checkpoint.heading });
                openWindow();
              }}
              onJumpToPassage={() => {
                readAloud.dismissCheckpoint();
                readAloud.jumpToHeading(checkpoint.heading);
              }}
            />
          ) : activeView === "diagram" && ask.available ? (
            <TutorDiagramCard
              diagram={diagram.diagram}
              generating={diagram.generating}
              error={diagram.error}
              disabled={(ask.status?.remaining ?? 0) <= 0}
              onSwitchKind={(kind) => void diagram.generate({ kind })}
              onSaveNote={async (_d, noteText) => {
                const r = await saveTutorNoteToChapter({
                  chapterId,
                  quote: checkpoint.heading,
                  note: noteText,
                });
                toast(r.ok ? "Diagram saved." : r.error, r.ok ? "success" : "error");
                if (r.ok) router.refresh();
                return r.ok;
              }}
              onDismiss={goToSummary}
            />
          ) : (
            <div className="space-y-3">
              {qaBelongsToCheckpoint && (ask.asked || ask.asking) ? (
                <div className="space-y-2">
                  {ask.answer || ask.asking ? (
                    <div className="rounded-lg bg-secondary px-4 py-3" aria-busy={ask.asking}>
                      {ask.answer ? (
                        <SafeMarkdown source={ask.answer} />
                      ) : (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                          Summarizing key takeaways...
                        </p>
                      )}
                    </div>
                  ) : null}
                  {ask.error ? <p className="text-sm text-destructive">{ask.error}</p> : null}
                  {ask.finished ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Button type="button" variant="ghost" size="sm" onClick={ask.copyAnswer}>
                        {ask.copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                        {ask.copied ? "Copied" : "Copy"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (readAloud.speakingSnippetId === `ckpt-ans-${ask.asked}`) readAloud.stopSnippet();
                          else readAloud.speakSnippet(markdownToPlainText(ask.answer), `ckpt-ans-${ask.asked}`);
                        }}
                      >
                        {readAloud.speakingSnippetId === `ckpt-ans-${ask.asked}` ? <Square aria-hidden /> : <Volume2 aria-hidden />}
                        {readAloud.speakingSnippetId === `ckpt-ans-${ask.asked}` ? "Stop listening" : "Listen"}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" disabled={savingNote} onClick={() => void handleSaveQa()}>
                        {noteSaved ? <Check aria-hidden /> : <Bookmark aria-hidden />}
                        {noteSaved ? "Saved" : "Save note"}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-lg bg-secondary px-4 py-3">
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                    Summarizing key takeaways...
                  </p>
                </div>
              )}

              {ask.available ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!isAskable(ask.question) || ask.locked) return;
                    setHadLocalTurn(true);
                    void sendAsk(ask.question, {
                      previous:
                        qaBelongsToCheckpoint && ask.asked && ask.answer
                          ? { question: ask.asked, answer: ask.answer }
                          : null,
                    });
                  }}
                  className="space-y-2 border-t border-border pt-3"
                >
                  <Textarea
                    rows={2}
                    maxLength={QUESTION_MAX}
                    value={ask.question}
                    onChange={(event) => ask.setQuestion(event.target.value)}
                    disabled={ask.locked}
                    placeholder="Ask a follow-up before wrapping up..."
                  />
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={ask.locked || !isAskable(ask.question)}>
                      Ask Tutor
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          )}
        </div>

        {stage === "checkin" ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-5 py-3">
            {ask.available ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (activeView === "voice") {
                    triggerTeachBack(checkpoint);
                  }
                  readAloud.dismissCheckpoint();
                  openWindow();
                }}
              >
                <PanelRight className="size-4" aria-hidden />
                Open in Side Panel
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="button"
              variant={checkInCompleted ? "default" : "outline"}
              size="sm"
              onClick={goToSummary}
            >
              {checkInCompleted ? "Continue to wrap-up" : "Skip to wrap-up"}
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          </div>
        ) : null}
    </CheckpointDialogShell>
  );
}
