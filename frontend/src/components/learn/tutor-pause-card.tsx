"use client";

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
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import {
  buildActivityHintPrompt,
  buildChapterEndSummaryPrompt,
  buildCheckpointSummaryPrompt,
  buildCodeExplainPrompt,
  buildDiagramExplainPrompt,
  buildQuotedQuestion,
} from "@/lib/read-aloud/prompts";
import { cn } from "@/lib/utils";

const FOCUS_OUTLINE =
  "[&_button:focus-visible]:outline-3 [&_button:focus-visible]:outline-offset-1 [&_button:focus-visible]:outline-focus";

/**
 * Why read-aloud stopped and what to do next, shown at the top of the AI Tutor: in the docked desktop
 * sidebar and in the phone sheet, which covers the player and its Continue button.
 */
export function TutorPauseCard({ onLeave }: { onLeave?: () => void }) {
  const { chapterFlow, sendAsk, triggerQuiz, triggerDiagram, triggerTeachBack } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  const pausedActivity = readAloud?.state.pausedForActivity ?? null;
  const pausedCheckpoint = readAloud?.state.pausedForCheckpoint ?? null;

  const handleContinue = () => {
    readAloud?.resume();
    onLeave?.();
  };
  const handleDismiss = () => {
    readAloud?.dismissCheckpoint();
    onLeave?.();
  };
  const askWithAutoPause = (prompt: string, styleOverride?: "direct" | "socratic") => {
    readAloud?.pauseForTutor();
    void sendAsk(prompt, styleOverride ? { style: styleOverride } : undefined);
  };

  if (pausedActivity) {
    return (
      <div className={cn("shrink-0 space-y-2 border-b border-border bg-secondary/70 px-4 py-3", FOCUS_OUTLINE)}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
            <Lightbulb className="size-3.5 text-primary" aria-hidden />
            {pausedActivity.kind === "diagram" || pausedActivity.kind === "code"
              ? `Paused on ${pausedActivity.label}`
              : `Paused for ${pausedActivity.label}`}
          </span>
          <button
            type="button"
            onClick={handleContinue}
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
    );
  }

  if (!pausedCheckpoint) return null;

  if (pausedCheckpoint.kind === "chapter-end") {
    return (
      <div className={cn("shrink-0 space-y-1.5 border-b border-border bg-secondary/70 px-4 py-2.5", FOCUS_OUTLINE)}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-bold text-foreground">
            <GraduationCap className="size-3.5 shrink-0 text-primary" aria-hidden />
            <span className="truncate">Chapter finished</span>
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <ChapterEndCompactBar onDismiss={handleDismiss} />
            <button
              type="button"
              onClick={handleDismiss}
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
    );
  }

  return (
    <div className={cn("shrink-0 space-y-2 border-b border-border bg-secondary/70 px-4 py-3", FOCUS_OUTLINE)}>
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
          onClick={handleContinue}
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
  );
}
