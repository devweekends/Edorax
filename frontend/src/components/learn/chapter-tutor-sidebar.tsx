"use client";

import { useEffect, useRef } from "react";
import {
  FileText,
  GitBranch,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  Mic,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { ChapterEndCompactBar } from "@/components/learn/chapter-end-wrapup";
import {
  AskChapterBody,
  AskMentorLink,
  TutorHeaderIcons,
} from "@/components/learn/ask-chapter-panel";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import { closesWindow } from "@/lib/ask-ai-window";
import {
  buildActivityHintPrompt,
  buildChapterEndSummaryPrompt,
  buildCheckpointSummaryPrompt,
  buildCodeExplainPrompt,
  buildDiagramExplainPrompt,
  buildQuotedQuestion,
} from "@/lib/read-aloud/prompts";
import { cn } from "@/lib/utils";

/** Header toggle button to open or close the right-hand AI Tutor sidebar. */
export function TutorSidebarToggle() {
  const { ask, windowOpen, openWindow, closeWindow } = useAskChapter();
  if (!ask.available) return null;

  return (
    <button
      type="button"
      onClick={(event) => (windowOpen ? closeWindow() : openWindow(event.currentTarget))}
      aria-expanded={windowOpen}
      aria-label={windowOpen ? "Close AI Tutor sidebar" : "Open AI Tutor sidebar"}
      title="Open AI Tutor sidebar (Alt+Shift+L)"
      className={cn(
        "hidden min-h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus md:inline-flex",
        windowOpen
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-muted"
      )}
    >
      <Sparkles className="size-3.5 shrink-0" aria-hidden />
      <span>AI Tutor</span>
    </button>
  );
}

/**
 * Docked right-hand AI Tutor sidebar for desktop reading view, hosting the unified chronological
 * chat timeline (`AskChapterBody`), Live Call & Settings header icons, and read-aloud quick actions.
 */
export function ChapterTutorSidebar({ docked }: { docked: boolean }) {
  const {
    chapterId,
    ask,
    personalization,
    chapterFlow,
    sendAsk,
    triggerQuiz,
    triggerDiagram,
    triggerTeachBack,
    windowOpen,
    openWindow,
    closeWindow,
  } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  const asideRef = useRef<HTMLElement>(null);

  // Keyboard shortcut: Alt+Shift+L toggles the AI Tutor sidebar / panel.
  useEffect(() => {
    if (!ask.available) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey || event.code !== "KeyL") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
      ) {
        return;
      }
      event.preventDefault();
      if (windowOpen) closeWindow();
      else openWindow();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ask.available, windowOpen, openWindow, closeWindow]);

  // Escape inside the docked sidebar closes it, without hijacking Escape meant for dialogs or popovers.
  useEffect(() => {
    if (!docked || !windowOpen || !ask.available) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!closesWindow(event)) return;
      if (
        document.querySelector(
          'dialog[open], [role="dialog"], [data-read-aloud-settings="true"]'
        )
      ) {
        return;
      }
      const active = document.activeElement;
      if (!active || !asideRef.current?.contains(active)) return;
      event.stopPropagation();
      closeWindow();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [docked, windowOpen, ask.available, closeWindow]);

  if (!docked || !windowOpen || !ask.available) return null;

  const activeSentence = readAloud?.state.activeSentenceText?.trim() ?? "";
  const activeHeading = readAloud?.state.activeSectionHeading?.trim() ?? "";
  const pausedActivity = readAloud?.state.pausedForActivity ?? null;
  const pausedCheckpoint = readAloud?.state.pausedForCheckpoint ?? null;
  const bookmark = personalization.data?.bookmarks[chapterId];
  const showResumeBookmark = Boolean(
    readAloud?.enabled &&
      readAloud.state.status === "idle" &&
      bookmark &&
      bookmark.sentenceIndex >= 1 &&
      bookmark.sentenceIndex < readAloud.state.totalSentences
  );

  const askWithAutoPause = (prompt: string, styleOverride?: "direct" | "socratic") => {
    readAloud?.pauseForTutor();
    void sendAsk(prompt, styleOverride ? { style: styleOverride } : undefined);
  };

  return (
    <aside
      ref={asideRef}
      aria-label="AI Tutor"
      className="hidden w-[340px] shrink-0 flex-col border-l border-border bg-card text-card-foreground md:flex xl:w-[360px] 2xl:w-[380px]"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Sparkles className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold leading-tight text-foreground">AI Tutor</h2>
          <p className="truncate text-xs text-muted-foreground">
            Ask, review, or talk
          </p>
        </div>
        <TutorHeaderIcons />
        <button
          type="button"
          onClick={closeWindow}
          aria-label="Close AI Tutor"
          className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      {pausedActivity ? (
        <div className="shrink-0 space-y-2 border-b border-border bg-secondary/70 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Lightbulb className="size-3.5 text-primary" aria-hidden />
              {pausedActivity.kind === "diagram" || pausedActivity.kind === "code"
                ? `Paused on ${pausedActivity.label}`
                : `Paused for ${pausedActivity.label}`}
            </span>
            <button
              type="button"
              onClick={() => readAloud?.resume()}
              className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Play className="size-3" aria-hidden />
              Continue
            </button>
          </div>
          {pausedActivity.promptText ? (
            <p className="line-clamp-2 text-xs text-muted-foreground">{pausedActivity.promptText}</p>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            {pausedActivity.kind === "diagram" || pausedActivity.kind === "code" ? (
              <button
                type="button"
                onClick={() =>
                  askWithAutoPause(
                    pausedActivity.kind === "diagram"
                      ? buildDiagramExplainPrompt(
                          pausedActivity.label,
                          pausedActivity.promptText,
                          pausedActivity.summary
                        )
                      : buildCodeExplainPrompt(
                          pausedActivity.label,
                          pausedActivity.promptText,
                          pausedActivity.summary
                        )
                  )
                }
                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
              >
                <Lightbulb className="size-3" aria-hidden />
                {pausedActivity.kind === "diagram" ? "Explain diagram" : "Explain code"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  askWithAutoPause(
                    buildActivityHintPrompt(pausedActivity.label, pausedActivity.promptText),
                    "socratic"
                  )
                }
                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
              >
                <Lightbulb className="size-3" aria-hidden />
                Hint (no spoiler)
              </button>
            )}
          </div>
        </div>
      ) : pausedCheckpoint && pausedCheckpoint.kind === "chapter-end" ? (
        <div className="shrink-0 space-y-1.5 border-b border-border bg-secondary/70 px-4 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-bold text-foreground">
              <GraduationCap className="size-3.5 shrink-0 text-primary" aria-hidden />
              <span className="truncate">Chapter finished</span>
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <ChapterEndCompactBar onDismiss={() => readAloud?.dismissCheckpoint()} />
              <button
                type="button"
                onClick={() => readAloud?.dismissCheckpoint()}
                aria-label="Dismiss chapter finish"
                className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-muted-foreground">
            <button
              type="button"
              onClick={() => void triggerQuiz("", pausedCheckpoint.quizCount ?? 3)}
              className="hover:text-foreground hover:underline"
            >
              Quiz
            </button>
            <button
              type="button"
              onClick={() => askWithAutoPause(buildChapterEndSummaryPrompt(pausedCheckpoint.hasChapterRecap))}
              className="hover:text-foreground hover:underline"
            >
              Summarize
            </button>
            <button
              type="button"
              onClick={() => triggerTeachBack(pausedCheckpoint)}
              className="hover:text-foreground hover:underline"
            >
              Voice
            </button>
            {chapterFlow?.canRateCourse ? (
              <button
                type="button"
                onClick={chapterFlow.openCourseRating}
                className="hover:text-foreground hover:underline"
              >
                Rate
              </button>
            ) : null}
            {chapterFlow ? (
              <button
                type="button"
                onClick={chapterFlow.openLessonFeedback}
                className="hover:text-foreground hover:underline"
              >
                Feedback
              </button>
            ) : null}
          </div>
        </div>
      ) : pausedCheckpoint ? (
        <div className="shrink-0 space-y-2 border-b border-border bg-secondary/70 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
              <GraduationCap className="size-3.5 text-primary" aria-hidden />
              {pausedCheckpoint.kind === "ai"
                ? `Concept check: ${pausedCheckpoint.heading}`
                : pausedCheckpoint.kind === "section"
                  ? `Section complete: ${pausedCheckpoint.heading}`
                  : "Paused after paragraph"}
            </span>
            <button
              type="button"
              onClick={() => readAloud?.resume()}
              className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Play className="size-3" aria-hidden />
              Continue
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                askWithAutoPause(
                  buildCheckpointSummaryPrompt(pausedCheckpoint.heading, pausedCheckpoint.excerpt)
                )
              }
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <FileText className="size-3" aria-hidden />
              Summarize
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerQuiz(
                  pausedCheckpoint.heading,
                  pausedCheckpoint.quizCount ?? 1
                )
              }
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <HelpCircle className="size-3" aria-hidden />
              Quiz
            </button>
            <button
              type="button"
              onClick={() => triggerTeachBack(pausedCheckpoint)}
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <Mic className="size-3" aria-hidden />
              Voice
            </button>
            <button
              type="button"
              onClick={() => void triggerDiagram({ kind: "auto", focus: pausedCheckpoint.heading })}
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <GitBranch className="size-3" aria-hidden />
              Diagram
            </button>
            <button
              type="button"
              onClick={() =>
                askWithAutoPause(
                  buildQuotedQuestion(
                    `Explain the subtle details in "${pausedCheckpoint.heading}": `,
                    pausedCheckpoint.excerpt
                  )
                )
              }
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <Sparkles className="size-3" aria-hidden />
              Explain
            </button>
          </div>
        </div>
      ) : activeSentence ? (
        <div className="shrink-0 space-y-1.5 border-b border-border bg-secondary/50 px-4 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {activeHeading ? activeHeading : "Active sentence"}
            </span>
          </div>
          <p className="line-clamp-2 text-xs text-foreground/90">{activeSentence}</p>
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <button
              type="button"
              onClick={() => askWithAutoPause(buildQuotedQuestion("Explain this clearly: ", activeSentence))}
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <Sparkles className="size-3" aria-hidden />
              Explain
            </button>
            <button
              type="button"
              onClick={() =>
                askWithAutoPause(
                  buildQuotedQuestion("Explain in simpler words with an example: ", activeSentence)
                )
              }
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <Lightbulb className="size-3" aria-hidden />
              Simplify
            </button>
            <button
              type="button"
              onClick={() =>
                askWithAutoPause(
                  buildQuotedQuestion(
                    "Summarize the surrounding section briefly: ",
                    readAloud?.state.activeParagraphText || activeSentence
                  )
                )
              }
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <FileText className="size-3" aria-hidden />
              Summarize
            </button>
            <button
              type="button"
              onClick={() => {
                readAloud?.pauseForTutor();
                void triggerQuiz(activeHeading || activeSentence.slice(0, 120));
              }}
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <HelpCircle className="size-3" aria-hidden />
              Quiz
            </button>
            <button
              type="button"
              onClick={() => {
                readAloud?.pauseForTutor();
                void triggerDiagram({ kind: "auto", focus: activeHeading || activeSentence });
              }}
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <GitBranch className="size-3" aria-hidden />
              Diagram
            </button>
          </div>
        </div>
      ) : showResumeBookmark && bookmark && readAloud ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-secondary/40 px-4 py-2 text-xs text-foreground">
          <span className="truncate font-medium">
            Last read to sentence #{bookmark.sentenceIndex + 1}
          </span>
          <button
            type="button"
            onClick={() => readAloud.play(bookmark.sentenceIndex)}
            className="inline-flex shrink-0 items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
          >
            <Play className="size-3" aria-hidden />
            Resume
          </button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-hidden">
        <AskChapterBody layout="sidebar" className="h-full" />
      </div>

      <div className="shrink-0 border-t border-border bg-card px-4 py-1">
        <AskMentorLink />
      </div>
    </aside>
  );
}
