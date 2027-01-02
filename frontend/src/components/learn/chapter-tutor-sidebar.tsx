"use client";

import { useEffect, useRef } from "react";
import {
  FileText,
  GitBranch,
  HelpCircle,
  Lightbulb,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { TutorPauseCard } from "@/components/learn/tutor-pause-card";
import {
  AskChapterBody,
  AskMentorLink,
  TutorHeaderIcons,
} from "@/components/learn/ask-chapter-panel";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import { closesWindow } from "@/lib/ask-ai-window";
import { buildQuotedQuestion } from "@/lib/read-aloud/prompts";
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
    sendAsk,
    triggerQuiz,
    triggerDiagram,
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
      // On the last sentence the chapter was read to the end: nothing is left to resume.
      bookmark.sentenceIndex < readAloud.state.totalSentences - 1
  );

  const askWithAutoPause = (prompt: string) => {
    readAloud?.pauseForTutor();
    void sendAsk(prompt);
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

      {pausedActivity || pausedCheckpoint ? (
        <TutorPauseCard />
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
