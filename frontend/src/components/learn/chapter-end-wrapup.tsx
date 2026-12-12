"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  Loader2,
  PartyPopper,
  Star,
} from "lucide-react";
import { scrollToNextCheckpoint } from "@buildment/learning-ui/components/learn/checkpoint-marker";
import { fireMiniConfetti } from "@buildment/learning-ui/components/learn/mini-confetti";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import { Button, buttonVariants } from "@/components/ui/button";
import { Progress, ProgressLabel } from "@/components/ui/progress";
import { firePartyPopper } from "@/lib/party-popper";
import { cn } from "@/lib/utils";

function formatStudyDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const remSecs = safe % 60;
  if (mins < 60) {
    return mins < 5 && remSecs >= 15 ? `${mins}m ${remSecs}s` : `${mins}m`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

/**
 * Unified Chapter-End summary and celebration screen rendered inside `ChapterEndDialog`
 * (Step 2 of 2, or directly when no check-in ran) so learners celebrate and advance in one dialog.
 */
export function ChapterEndSummaryView({
  chapterTitle,
  onBackToReview,
  onStayOnChapter,
}: {
  chapterTitle: string;
  onBackToReview?: () => void;
  onStayOnChapter: () => void;
}) {
  const { chapterFlow, sessionStats } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  const router = useRouter();
  const confettiRef = useRef<HTMLDivElement>(null);
  const navTimerRef = useRef<number | null>(null);
  const [justCompleted, setJustCompleted] = useState(false);

  useEffect(() => {
    return () => {
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
    };
  }, []);

  if (!chapterFlow) return null;

  const isComplete = chapterFlow.chapterComplete || justCompleted;
  const completedCount = Math.min(chapterFlow.courseTotal, Math.max(0, chapterFlow.courseCompleted));
  const percent =
    chapterFlow.courseTotal > 0 ? Math.round((completedCount / chapterFlow.courseTotal) * 100) : 0;
  const isFinalCourseComplete =
    chapterFlow.courseTotal > 0 && completedCount >= chapterFlow.courseTotal && isComplete;
  const remainingCheckpoints = Math.max(
    0,
    chapterFlow.checkpointsTotal - chapterFlow.checkpointsCompleted
  );
  const canContinueNext = Boolean(
    chapterFlow.nextHref && (!chapterFlow.nextLocked || isComplete)
  );
  const studySeconds = Math.max(
    chapterFlow.studyChapterTotalSeconds,
    chapterFlow.studySessionSeconds
  );

  // Build 2–3 clean, learner-facing stat cards without noisy internal counters.
  const cards: Array<{ key: string; value: string; label: string }> = [];
  if (sessionStats.quizAnswered > 0) {
    cards.push({
      key: "review",
      value: `${sessionStats.quizCorrect}/${sessionStats.quizAnswered}`,
      label: "Quiz score",
    });
  } else if (sessionStats.teachBackCount > 0) {
    cards.push({
      key: "review",
      value: `${sessionStats.teachBackStrong}/${sessionStats.teachBackCount}`,
      label: "Voice strong",
    });
  } else if (chapterFlow.checkpointsTotal > 0) {
    cards.push({
      key: "review",
      value: `${chapterFlow.checkpointsCompleted}/${chapterFlow.checkpointsTotal}`,
      label: "Checkpoints",
    });
  }

  cards.push(
    studySeconds >= 30
      ? { key: "reading", value: formatStudyDuration(studySeconds), label: "Time studied" }
      : { key: "reading", value: "100%", label: "Chapter read" }
  );

  if (chapterFlow.courseTotal > 0) {
    cards.push({
      key: "course",
      value: `${completedCount}/${chapterFlow.courseTotal}`,
      label: "Course chapters",
    });
  }

  const triggerInPlaceCelebration = (isCourseDone: boolean) => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (isCourseDone) {
        firePartyPopper();
      } else if (confettiRef.current) {
        fireMiniConfetti(confettiRef.current);
      }
    }
  };

  const handleCompleteAndContinue = async () => {
    const ok = await chapterFlow.markComplete({ openCelebrationModal: false });
    if (!ok) return;

    const projectedCompleted = Math.min(
      chapterFlow.courseTotal,
      chapterFlow.courseCompleted + (chapterFlow.chapterComplete ? 0 : 1)
    );
    const willFinishCourse =
      chapterFlow.courseTotal > 0 && projectedCompleted >= chapterFlow.courseTotal;
    setJustCompleted(true);
    triggerInPlaceCelebration(willFinishCourse);

    if (chapterFlow.nextHref && (!chapterFlow.nextLocked || true)) {
      const targetHref = chapterFlow.nextHref;
      navTimerRef.current = window.setTimeout(() => {
        readAloud?.stop();
        readAloud?.dismissCheckpoint();
        router.push(targetHref);
      }, 700);
    }
  };

  const handleGoNext = () => {
    if (!chapterFlow.nextHref) return;
    readAloud?.stop();
    readAloud?.dismissCheckpoint();
    router.push(chapterFlow.nextHref);
  };

  let titleText = "Ready to wrap up";
  let subtitleText = `You finished reading "${chapterTitle}".`;
  if (isFinalCourseComplete) {
    titleText = "You completed the course!";
    subtitleText = "All chapters are done. Great consistency.";
  } else if (isComplete) {
    titleText = "Chapter complete!";
    subtitleText = `Progress saved for "${chapterTitle}".`;
  } else if (chapterFlow.reflectionPending) {
    titleText = "Almost finished";
    subtitleText = "Complete your chapter reflection below to mark this chapter done.";
  } else if (!chapterFlow.canMarkComplete && remainingCheckpoints > 0) {
    titleText = "Finish remaining checks";
    subtitleText = `${remainingCheckpoints} required checkpoint${remainingCheckpoints === 1 ? "" : "s"} left on the page.`;
  }

  return (
    <div ref={confettiRef} className="space-y-5">
      <div className="flex flex-col items-center text-center">
        <div
          className={cn(
            "flex size-12 items-center justify-center rounded-full motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-200",
            isComplete
              ? "bg-primary text-primary-foreground"
              : "bg-secondary text-primary"
          )}
        >
          {isComplete ? (
            <PartyPopper className="size-6" aria-hidden />
          ) : (
            <CheckCircle2 className="size-6" aria-hidden />
          )}
        </div>
        <h3 className="mt-3 text-xl font-bold tracking-tight text-foreground">{titleText}</h3>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">{subtitleText}</p>
      </div>

      {cards.length > 0 ? (
        <div
          aria-label="Chapter session stats"
          className={cn(
            "grid gap-2.5",
            cards.length === 2 ? "grid-cols-2" : "grid-cols-3"
          )}
        >
          {cards.map((card) => (
            <div
              key={card.key}
              className="rounded-xl border border-border bg-secondary/35 px-3 py-2.5 text-center"
            >
              <p className="text-base font-bold tabular-nums text-foreground">{card.value}</p>
              <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">{card.label}</p>
            </div>
          ))}
        </div>
      ) : null}

      {chapterFlow.courseTotal > 0 ? (
        <div className="rounded-xl border border-border bg-muted/30 p-3.5">
          <Progress
            value={percent}
            className="gap-2.5 [&_[data-slot=progress-track]]:h-2 [&_[data-slot=progress-indicator]]:duration-200"
          >
            <ProgressLabel className="text-xs font-medium">Course progress</ProgressLabel>
            <span className="ml-auto text-xs font-semibold tabular-nums text-foreground">
              {completedCount} of {chapterFlow.courseTotal} ({percent}%)
            </span>
          </Progress>
        </div>
      ) : null}

      {chapterFlow.recap ? (
        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
          <li>{chapterFlow.recap.checks}</li>
          <li>{chapterFlow.recap.next}</li>
        </ul>
      ) : null}

      <div className="space-y-2.5 pt-1">
        {!isComplete && chapterFlow.reflectionPending ? (
          <Button
            type="button"
            className="h-11 w-full rounded-xl font-semibold"
            onClick={() => {
              onStayOnChapter();
              window.setTimeout(() => {
                document
                  .querySelector('nav[aria-label="Chapter navigation"]')
                  ?.scrollIntoView({ behavior: "smooth", block: "center" });
              }, 60);
            }}
          >
            Complete reflection below
            <ArrowRight className="size-4" aria-hidden />
          </Button>
        ) : !isComplete && chapterFlow.canMarkComplete ? (
          <Button
            type="button"
            disabled={chapterFlow.markingComplete}
            onClick={() => void handleCompleteAndContinue()}
            className="h-11 w-full rounded-xl font-semibold"
          >
            {chapterFlow.markingComplete ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            ) : (
              <PartyPopper className="size-4" aria-hidden />
            )}
            <span className="truncate">
              {chapterFlow.markingComplete
                ? "Saving progress…"
                : chapterFlow.nextHref
                  ? chapterFlow.nextTitle
                    ? `Complete & continue to ${chapterFlow.nextTitle}`
                    : "Complete & continue to next chapter"
                  : "Mark chapter complete"}
            </span>
            {!chapterFlow.markingComplete && chapterFlow.nextHref ? (
              <ArrowRight className="size-4 shrink-0" aria-hidden />
            ) : null}
          </Button>
        ) : !isComplete && remainingCheckpoints > 0 ? (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full rounded-xl font-semibold"
            onClick={() => {
              onStayOnChapter();
              window.setTimeout(() => scrollToNextCheckpoint(), 60);
            }}
          >
            Go to remaining checkpoint ({remainingCheckpoints} left)
            <ArrowRight className="size-4" aria-hidden />
          </Button>
        ) : isFinalCourseComplete ? (
          <Link
            href="/my-courses"
            onClick={onStayOnChapter}
            className={cn(buttonVariants(), "h-11 w-full rounded-xl font-semibold")}
          >
            View my courses
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        ) : canContinueNext ? (
          <Button
            type="button"
            onClick={handleGoNext}
            className="h-11 w-full rounded-xl font-semibold"
          >
            <span className="truncate">
              {chapterFlow.nextTitle
                ? `Continue to ${chapterFlow.nextTitle}`
                : "Continue to next chapter"}
            </span>
            <ArrowRight className="size-4 shrink-0" aria-hidden />
          </Button>
        ) : null}

        <div className="flex flex-wrap items-center justify-center gap-1 pt-0.5 text-xs">
          {onBackToReview ? (
            <Button type="button" variant="ghost" size="xs" onClick={onBackToReview}>
              <ArrowLeft className="size-3.5" aria-hidden />
              Back to review
            </Button>
          ) : null}
          {chapterFlow.canRateCourse ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                onStayOnChapter();
                chapterFlow.openCourseRating();
              }}
            >
              <Star
                className={cn(
                  "size-3.5",
                  chapterFlow.myCourseRating && "fill-current text-brand-yellow"
                )}
                aria-hidden
              />
              {chapterFlow.myCourseRating
                ? `Rated ${chapterFlow.myCourseRating.rating}/5`
                : "Rate course"}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              onStayOnChapter();
              chapterFlow.openLessonFeedback();
            }}
          >
            <Flag className="size-3.5" aria-hidden />
            Give feedback
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={onStayOnChapter}>
            Stay on chapter
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Single compact primary CTA shared by the AI Tutor Side Panel banner and the
 * Guided-Mode-OFF player finish strip.
 */
export function ChapterEndCompactBar({ onDismiss }: { onDismiss?: () => void }) {
  const { chapterFlow } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  const router = useRouter();

  if (!chapterFlow) return null;

  const remainingCheckpoints = Math.max(
    0,
    chapterFlow.checkpointsTotal - chapterFlow.checkpointsCompleted
  );
  const canContinueNext = Boolean(
    chapterFlow.nextHref && (!chapterFlow.nextLocked || chapterFlow.chapterComplete)
  );

  if (chapterFlow.chapterComplete) {
    if (canContinueNext && chapterFlow.nextHref) {
      return (
        <Button
          type="button"
          size="xs"
          onClick={() => {
            readAloud?.stop();
            onDismiss?.();
            router.push(chapterFlow.nextHref!);
          }}
          className="h-7 gap-1 px-2.5 text-[11px]"
        >
          <span className="max-w-[10rem] truncate">
            {chapterFlow.nextTitle ? `Next: ${chapterFlow.nextTitle}` : "Next chapter"}
          </span>
          <ArrowRight className="size-3 shrink-0" aria-hidden />
        </Button>
      );
    }
    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => {
          onDismiss?.();
          chapterFlow.replayCelebration();
        }}
        className="h-7 gap-1 px-2 text-[11px]"
      >
        <PartyPopper className="size-3" aria-hidden />
        Celebration
      </Button>
    );
  }

  if (chapterFlow.reflectionPending) {
    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => {
          onDismiss?.();
          document
            .querySelector('nav[aria-label="Chapter navigation"]')
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
        }}
        className="h-7 gap-1 px-2 text-[11px]"
      >
        Complete reflection
      </Button>
    );
  }

  if (chapterFlow.canMarkComplete) {
    return (
      <Button
        type="button"
        size="xs"
        disabled={chapterFlow.markingComplete}
        onClick={async () => {
          const ok = await chapterFlow.markComplete({ openCelebrationModal: true });
          if (ok) onDismiss?.();
        }}
        className="h-7 gap-1 px-2.5 text-[11px]"
      >
        {chapterFlow.markingComplete ? (
          <Loader2 className="size-3 animate-spin motion-reduce:animate-none" aria-hidden />
        ) : (
          <PartyPopper className="size-3" aria-hidden />
        )}
        <span>{chapterFlow.markingComplete ? "Saving…" : "Mark complete"}</span>
      </Button>
    );
  }

  if (remainingCheckpoints > 0) {
    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => {
          onDismiss?.();
          scrollToNextCheckpoint();
        }}
        className="h-7 gap-1 px-2 text-[11px]"
      >
        {remainingCheckpoints} check{remainingCheckpoints === 1 ? "" : "s"} left
      </Button>
    );
  }

  return null;
}
