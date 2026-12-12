"use client";

import { useRef, useEffect, useState, useCallback, useMemo } from "react";
import { useBrowserStorage, useHydrated } from "@/lib/use-browser-storage";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ChapterSidebar, SidebarToggle } from "@/components/learn/chapter-sidebar";
import { ChapterHighlights } from "@/components/learn/chapter-highlights";
import { ChapterToc, TocToggle } from "@/components/learn/chapter-toc";
import { ChapterNav } from "@/components/learn/chapter-nav";
import { ReadingProgressBar, useReadingProgress } from "@/components/learn/chapter-progress-bar";
import { CheckpointHeaderLabel } from "@/components/learn/checkpoint-header-label";
import { ChecklistProvider } from "@/components/learn/checklist";
import { LearningLogProvider } from "@/components/learn/learning-log";
import { UserMenuDropdown } from "@/components/user-menu-dropdown";
import { ReaderShellFade, ReaderShellSkeleton } from "@/components/learn/reader-shell-skeleton";
import { FocusModeToggle, ReaderFocusDock } from "@/components/learn/reader-focus-dock";
import { cn } from "@/lib/utils";
import { useReaderLayout } from "@/lib/use-reader-layout";
import type { Heading } from "@/shared/lib/mdx-headings";
import type { ReaderHighlight } from "@/shared/api/reader";
import type { SyllabusModule } from "@/components/learn/course-syllabus";
import type { ModuleVersionsItem } from "@/shared/api/module-versions";
import { AskHelpDialog } from "@/components/help/ask-help-dialog";
import { ReportIssueDialog } from "@/components/help/report-issue-dialog";
import { EarlierAnswersButton, EarlierAnswersProvider } from "@/components/learn/earlier-answers";
import { StudyClock } from "@/components/learn/study-time-chip";
import { useStudySession } from "@/lib/use-study-session";
import { useMascot } from "@/lib/engagement/use-mascot";
import { ThemeToggle } from "@/components/theme-toggle";
import type { HelpThreadView } from "@/shared/api/help";
import { HeadingNotesProvider } from "@/components/learn/heading-note";
import { ChapterAudio } from "@/components/learn/chapter-audio";
import { CourseRatingModal, CourseRatingPrompt } from "@/components/learn/course-rating-modal";
import { ReaderRatingButton } from "@/components/learn/course-rating-link";
import { AskChapterPanel } from "@/components/learn/ask-chapter-panel";
import {
  AskChapterProvider,
  useAskChapter,
  type ChapterFlowControls,
} from "@/components/learn/ask-chapter-context";
import { ChapterCompleteCelebrationModal } from "@/components/learn/chapter-complete-celebration-modal";
import { markChapterComplete } from "@/server/actions/progress";
import { playFeedback } from "@/lib/sound-feedback";
import { toast } from "@/components/ui/app-toast";
import { fireMiniConfetti } from "@buildment/learning-ui/components/learn/mini-confetti";
import { AskAiFloating } from "@/components/learn/ask-ai-floating";
import { ChapterReadAloudProvider } from "@/components/learn/chapter-read-aloud-context";
import { ChapterReadAloudBar, ReadAloudTrigger } from "@/components/learn/chapter-read-aloud";
import { ChapterCheckpointModal } from "@/components/learn/chapter-checkpoint-modal";
import { ChapterTutorSidebar, TutorSidebarToggle } from "@/components/learn/chapter-tutor-sidebar";
import type { ChapterNarration } from "@/lib/narration";
import { PredictRevealProvider } from "@buildment/learning-ui/components/learn/predict-reveal";
import { ChapterLinkProvider } from "@buildment/learning-ui/components/learn/chapter-link-context";
import { subscribeChapterProgressChanged } from "@/lib/chapter-progress-sync";

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-muted px-1 font-mono text-xs text-foreground">
      {children}
    </kbd>
  );
}

function FocusProgressBar({ scrollRef }: { scrollRef: React.RefObject<HTMLElement | null> }) {
  const { progress } = useReadingProgress(scrollRef);
  if (progress <= 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[55] h-0.5 bg-border/80">
      <div
        className="h-full bg-foreground/40 transition-[width] duration-300"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}

function ChapterTocToggle({
  rightCollapsed,
  onToggle,
  dockedDesktop,
}: {
  rightCollapsed: boolean;
  onToggle: () => void;
  dockedDesktop: boolean;
}) {
  const { ask, windowOpen, closeWindow } = useAskChapter();
  const tutorDockedOpen = dockedDesktop && windowOpen && ask.available;
  return (
    <TocToggle
      collapsed={rightCollapsed || tutorDockedOpen}
      onClick={() => {
        if (tutorDockedOpen) {
          closeWindow();
          if (rightCollapsed) onToggle();
          return;
        }
        onToggle();
      }}
    />
  );
}

function ChapterRightRail({
  headings,
  rightCollapsed,
  onToggle,
  isMobile,
  focusMode,
}: {
  headings: Heading[];
  rightCollapsed: boolean;
  onToggle: () => void;
  isMobile: boolean;
  focusMode: boolean;
}) {
  const { ask, windowOpen } = useAskChapter();
  const dockedDesktop = !isMobile && !focusMode;
  const tutorDockedOpen = dockedDesktop && windowOpen && ask.available;
  return (
    <>
      <ChapterTutorSidebar docked={dockedDesktop} />
      <ChapterToc
        headings={headings}
        collapsed={rightCollapsed || tutorDockedOpen}
        onToggle={onToggle}
        mobileSheet={isMobile || focusMode}
      />
    </>
  );
}

export function ChapterReaderShell({
  courseSlug,
  courseTitle,
  lessonLabel,
  chapterTitle,
  modules,
  moduleVersions = [],
  headings,
  prev,
  next,
  chapterSlug,
  chapterId,
  estimatedMinutes = null,
  readerMode = "DEFAULT",
  learningLogAnswers = {},
  checklistState = {},
  chapterComplete,
  canMarkComplete,
  checkpointsCompleted,
  checkpointsTotal,
  isGateChapter = false,
  nextLocked,
  reflectionPending = false,
  projectGoal = null,
  variant = null,
  recap,
  headingNotes = {},
  highlights = [],
  focusHighlightId = null,
  predictGate = false,
  predictRevealed = true,
  promptCourseRating = false,
  canRateCourse = false,
  myCourseRating = null,
  courseId,
  helpThread,
  narration = null,
  heroVideo = null,
  user,
  signOutAction,
  children,
}: {
  courseSlug: string;
  courseTitle: string;
  lessonLabel: string;
  chapterTitle: string;
  chapterSlug: string;
  chapterId: string;
  estimatedMinutes?: number | null;
  readerMode?: "DEFAULT" | "QUIZ";
  learningLogAnswers?: Record<string, string>;
  checklistState?: Record<string, boolean>;
  chapterComplete: boolean;
  canMarkComplete: boolean;
  checkpointsCompleted: number;
  checkpointsTotal: number;
  isGateChapter?: boolean;
  nextLocked: boolean;
  reflectionPending?: boolean;
  projectGoal?: string | null;
  /** The learner's variant in a course family; the shell is already themed by it. */
  variant?: { productName: string; label: string } | null;
  recap?: { checks: string; open: string; next: string };
  headingNotes?: Record<string, string>;
  highlights?: ReaderHighlight[];
  /** Set when the learner opened the chapter from a link to one highlight. */
  focusHighlightId?: string | null;
  predictGate?: boolean;
  predictRevealed?: boolean;
  promptCourseRating?: boolean;
  canRateCourse?: boolean;
  myCourseRating?: { rating: number; review: string | null } | null;
  courseId: string;
  helpThread: HelpThreadView | null;
  /** Listen-along audio for this chapter, when its course has it. */
  narration?: ChapterNarration | null;
  /** Lead chapter video hoisted to span the full width of the reading pane under the title. */
  heroVideo?: React.ReactNode;
  modules: SyllabusModule[];
  /** Modules with alternative versions, for the sidebar switch and vote card. */
  moduleVersions?: ModuleVersionsItem[];
  headings: Heading[];
  prev?: { slug: string; title: string; moduleOrder: number; order: number };
  next?: { slug: string; title: string; moduleOrder: number; order: number };
  user: { id: string; name?: string | null; email?: string | null; image?: string | null };
  signOutAction: () => Promise<void>;
  children: React.ReactNode;
}) {
  const {
    isMobile,
    leftCollapsed,
    setLeftCollapsed,
    rightCollapsed,
    setRightCollapsed,
    skipSkeleton,
  } = useReaderLayout(courseSlug);
  const scrollRef = useRef<HTMLElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const router = useRouter();
  const hydrated = useHydrated();
  const [focusStored, setFocusStored] = useBrowserStorage("buildment:reader-focus", "0");
  // "1": the reader chose focus mode. "quiz": a quiz chapter turned it on, so it ends with the quiz.
  const focusMode = hydrated && (focusStored === "1" || focusStored === "quiz");

  const [showSkeleton, setShowSkeleton] = useState(!skipSkeleton);
  const [mentorOpen, setMentorOpen] = useState(false);
  const openMentor = useCallback(() => setMentorOpen(true), []);
  const study = useStudySession(chapterId);
  const [markedCompleteChapterId, setMarkedCompleteChapterId] = useState<string | null>(null);
  const effectiveChapterComplete = chapterComplete || markedCompleteChapterId === chapterId;
  const [tutorCelebrationOpen, setTutorCelebrationOpen] = useState(false);
  const [tutorMarkingComplete, setTutorMarkingComplete] = useState(false);
  const [tutorRatingOpen, setTutorRatingOpen] = useState(false);
  const [tutorReportOpen, setTutorReportOpen] = useState(false);
  const layoutBeforeFocus = useRef({ left: true, right: true });
  const skipFocusRestore = useRef(false);
  const wantsFullscreen = useRef(false);

  // After a long while on an unfinished chapter, the helper mascot offers a mentor.
  const { track } = useMascot({
    watchChapter: effectiveChapterComplete ? null : { chapterId, estimatedMinutes },
  });
  const quizAutoFocusSlug = useRef<string | null>(null);

  const courseCompletedCount =
    modules.reduce((total, module) => total + module.completedCount, 0) +
    (!chapterComplete && markedCompleteChapterId === chapterId ? 1 : 0);
  const courseTotalCount = modules.reduce((total, module) => total + module.chapters.length, 0);
  const nextChapterHref = next ? `/courses/${courseSlug}/${next.slug}` : undefined;

  const markCompleteFromTutor = useCallback(
    async (opts?: { openCelebrationModal?: boolean }) => {
      if (
        tutorMarkingComplete ||
        effectiveChapterComplete ||
        !canMarkComplete ||
        reflectionPending
      ) {
        return false;
      }
      setTutorMarkingComplete(true);
      try {
        const result = await markChapterComplete({ chapterId });
        if (!result.ok) {
          toast(result.error, "error");
          return false;
        }
        setMarkedCompleteChapterId(chapterId);
        if (
          scrollRef.current &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ) {
          fireMiniConfetti(scrollRef.current);
        }
        playFeedback("completion");
        track({ type: "chapter_completed", chapterId });
        if (opts?.openCelebrationModal !== false) {
          setTutorCelebrationOpen(true);
        }
        router.refresh();
        return true;
      } finally {
        setTutorMarkingComplete(false);
      }
    },
    [
      canMarkComplete,
      chapterId,
      effectiveChapterComplete,
      reflectionPending,
      router,
      track,
      tutorMarkingComplete,
    ]
  );

  const replayCelebrationFromTutor = useCallback(() => {
    if (
      scrollRef.current &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      fireMiniConfetti(scrollRef.current);
    }
    playFeedback("completion");
    setTutorCelebrationOpen(true);
  }, []);

  const chapterFlow = useMemo<ChapterFlowControls>(
    () => ({
      courseSlug,
      recap,
      chapterComplete: effectiveChapterComplete,
      canMarkComplete,
      reflectionPending,
      checkpointsCompleted,
      checkpointsTotal,
      courseCompleted: courseCompletedCount,
      courseTotal: courseTotalCount,
      nextHref: nextChapterHref,
      nextTitle: next?.title,
      nextLocked,
      canRateCourse,
      myCourseRating,
      studySessionSeconds: study.sessionSeconds,
      studyChapterTotalSeconds: study.chapterTotalSeconds,
      markingComplete: tutorMarkingComplete,
      markComplete: markCompleteFromTutor,
      replayCelebration: replayCelebrationFromTutor,
      openCourseRating: () => setTutorRatingOpen(true),
      openLessonFeedback: () => setTutorReportOpen(true),
    }),
    [
      canMarkComplete,
      canRateCourse,
      checkpointsCompleted,
      checkpointsTotal,
      courseCompletedCount,
      courseSlug,
      courseTotalCount,
      effectiveChapterComplete,
      markCompleteFromTutor,
      myCourseRating,
      next?.title,
      nextChapterHref,
      nextLocked,
      recap,
      reflectionPending,
      replayCelebrationFromTutor,
      study.chapterTotalSeconds,
      study.sessionSeconds,
      tutorMarkingComplete,
    ]
  );

  // Single coalesced refresh for every block, checklist, learning log, and future
  // component whose API call updates chapter progress on the server.
  useEffect(() => {
    let pendingTimer: number | null = null;
    const scheduleRefresh = () => {
      if (pendingTimer !== null) return;
      pendingTimer = window.setTimeout(() => {
        pendingTimer = null;
        router.refresh();
      }, 0);
    };
    const unsubscribe = subscribeChapterProgressChanged(scheduleRefresh);
    return () => {
      unsubscribe();
      if (pendingTimer !== null) window.clearTimeout(pendingTimer);
    };
  }, [router]);

  const exitFocusMode = useCallback(async () => {
    skipFocusRestore.current = false;
    wantsFullscreen.current = false;
    setFocusStored("0");
    setLeftCollapsed(layoutBeforeFocus.current.left);
    setRightCollapsed(layoutBeforeFocus.current.right);
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        /* user gesture may be required */
      }
    }
  }, [setFocusStored, setLeftCollapsed, setRightCollapsed]);

  const enterFocusMode = useCallback(async (source: "reader" | "quiz" = "reader") => {
    skipFocusRestore.current = true;
    const alreadyOn = focusStored === "1" || focusStored === "quiz";
    if (!alreadyOn) {
      layoutBeforeFocus.current = { left: leftCollapsed, right: rightCollapsed };
    }
    // A quiz never downgrades focus mode the reader chose.
    if (!(source === "quiz" && focusStored === "1")) setFocusStored(source === "quiz" ? "quiz" : "1");
    setLeftCollapsed(true);
    setRightCollapsed(true);
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      /* fullscreen optional */
    }
    wantsFullscreen.current = Boolean(document.fullscreenElement);
  }, [focusStored, leftCollapsed, rightCollapsed, setFocusStored, setLeftCollapsed, setRightCollapsed]);

  const toggleFocusMode = useCallback(() => {
    if (focusMode) void exitFocusMode();
    else void enterFocusMode();
  }, [focusMode, enterFocusMode, exitFocusMode]);

  useEffect(() => {
    if (!hydrated || (focusStored !== "1" && focusStored !== "quiz")) {
      skipFocusRestore.current = false;
      return;
    }
    if (skipFocusRestore.current) return;
    skipFocusRestore.current = true;
    layoutBeforeFocus.current = { left: leftCollapsed, right: rightCollapsed };
    setLeftCollapsed(true);
    setRightCollapsed(true);
  }, [hydrated, focusStored, leftCollapsed, rightCollapsed, setLeftCollapsed, setRightCollapsed]);

  useEffect(() => {
    if (!focusMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") void exitFocusMode();
    };
    const onFullscreenChange = () => {
      if (!document.fullscreenElement && wantsFullscreen.current) {
        void exitFocusMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [focusMode, exitFocusMode]);

  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [chapterSlug]);

  // `[` / `]` move between chapters. Arrow keys are left alone: code blocks scroll
  // sideways with them and some interactive blocks use them for their own steps.
  const prevHref = prev ? `/courses/${courseSlug}/${prev.slug}` : null;
  const nextHref = next && !nextLocked ? `/courses/${courseSlug}/${next.slug}` : null;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], dialog[open]")) {
        return;
      }
      if (event.key === "]" && nextHref) router.push(nextHref);
      else if (event.key === "[" && prevHref) router.push(prevHref);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router, prevHref, nextHref]);

  useEffect(() => {
    if (readerMode !== "QUIZ") return;
    if (quizAutoFocusSlug.current === chapterSlug) return;
    quizAutoFocusSlug.current = chapterSlug;
    void enterFocusMode("quiz");
  }, [chapterSlug, readerMode, enterFocusMode]);

  // Focus mode that a quiz turned on must not follow the reader to a reading chapter,
  // where it would hide the chapter list with no sign of why. The saved layout may be
  // lost by then (a reload, a new chapter), so bring the chapter list back on desktop.
  useEffect(() => {
    if (!hydrated || readerMode === "QUIZ" || focusStored !== "quiz") return;
    void exitFocusMode().then(() => {
      if (!isMobile) setLeftCollapsed(false);
    });
  }, [hydrated, readerMode, focusStored, exitFocusMode, isMobile, setLeftCollapsed]);

  useEffect(() => {
    if (readerMode !== "QUIZ") return;
    const onQuizExitFocus = () => {
      void exitFocusMode();
    };
    window.addEventListener("buildment:quiz-perfect", onQuizExitFocus);
    window.addEventListener("buildment:quiz-exit", onQuizExitFocus);
    return () => {
      window.removeEventListener("buildment:quiz-perfect", onQuizExitFocus);
      window.removeEventListener("buildment:quiz-exit", onQuizExitFocus);
    };
  }, [readerMode, exitFocusMode]);

  // The quiz asks for focus mode again from a click ("Start quiz", "Return to full
  // screen"), which is the user gesture full screen needs.
  useEffect(() => {
    if (readerMode !== "QUIZ") return;
    const onQuizFocus = () => {
      if (!focusMode) {
        void enterFocusMode("quiz");
        return;
      }
      if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined);
    };
    window.addEventListener("buildment:quiz-focus", onQuizFocus);
    return () => window.removeEventListener("buildment:quiz-focus", onQuizFocus);
  }, [readerMode, focusMode, enterFocusMode]);

  useEffect(() => {
    if (!showSkeleton) return;
    const timer = window.setTimeout(() => setShowSkeleton(false), 280);
    return () => window.clearTimeout(timer);
  }, [chapterSlug, showSkeleton]);

  return (
    <AskChapterProvider
      chapterId={chapterId}
      headings={headings}
      enabled={readerMode !== "QUIZ"}
      onAskMentor={openMentor}
      chapterFlow={chapterFlow}
    >
    <ChapterReadAloudProvider articleRef={articleRef} scrollRef={scrollRef} chapterId={chapterId} enabled={readerMode !== "QUIZ"}>
    <div
      data-reader-mode={readerMode}
      className={cn("relative h-[100dvh] overflow-hidden bg-background text-foreground", focusMode && "bg-background")}
    >
      {showSkeleton && !skipSkeleton ? (
        <div className="pointer-events-none absolute inset-0 z-10" aria-hidden>
          <ReaderShellSkeleton visible />
        </div>
      ) : null}

      <ReaderShellFade>
        {!focusMode && (
          <header className="shrink-0 border-b border-border bg-card">
            <div className="flex min-h-14 items-center gap-1 px-2 py-1 sm:gap-2 sm:px-4">
              <Link
                href={`/courses/${courseSlug}`}
                aria-label={`Back to ${courseTitle}`}
                className="grid size-11 place-items-center rounded-md text-foreground outline-none transition-colors hover:bg-muted focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-brand-yellow"
              >
                <ArrowLeft className="size-5" aria-hidden />
              </Link>
              <div className="min-w-0 flex-1 px-1">
                {/* The course name keeps "where am I" answered on every lesson, not only the course page. */}
                <p className="truncate text-[13px] text-muted-foreground">
                  <span className="tabular-nums">{lessonLabel}</span>
                  <span aria-hidden> · </span>
                  {courseTitle}
                </p>
                <p className="truncate text-[15px] font-bold leading-tight text-foreground">{chapterTitle}</p>
              </div>
              <CheckpointHeaderLabel
                completed={checkpointsCompleted}
                total={checkpointsTotal}
                chapterComplete={effectiveChapterComplete}
              />
              <StudyClock
                className="hidden sm:flex"
                status={study.status}
                pauseReason={study.pauseReason}
                busy={study.busy}
                sessionSeconds={study.sessionSeconds}
                chapterTotalSeconds={study.chapterTotalSeconds}
                estimatedMinutes={estimatedMinutes}
                onStart={study.start}
                onPause={study.pause}
                onResume={study.resume}
                onStop={study.stop}
              />
              <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                <SidebarToggle
                  collapsed={leftCollapsed}
                  onClick={() => setLeftCollapsed(!leftCollapsed)}
                />
                {/* Always in the bar: on a narrow or zoomed window the flag by the lesson heading scrolls out of view. The label hides on small screens. */}
                <ReportIssueDialog courseId={courseId} chapterId={chapterId} chapterTitle={chapterTitle} variant="button" />
                {canRateCourse ? (
                  <ReaderRatingButton courseSlug={courseSlug} courseTitle={courseTitle} rating={myCourseRating} />
                ) : null}
                <AskHelpDialog
                  open={mentorOpen}
                  onOpenChange={setMentorOpen}
                  courseId={courseId}
                  courseSlug={courseSlug}
                  chapterId={chapterId}
                  chapterTitle={chapterTitle}
                  viewerId={user.id}
                  thread={helpThread}
                />
                <div className="hidden items-center gap-1.5 sm:flex">
                  <ThemeToggle />
                  <FocusModeToggle active={focusMode} onClick={toggleFocusMode} />
                </div>
                <div className="hidden items-center gap-1.5 md:flex">
                  {readerMode !== "QUIZ" ? <TutorSidebarToggle /> : null}
                  <ChapterTocToggle
                    rightCollapsed={rightCollapsed}
                    onToggle={() => setRightCollapsed(!rightCollapsed)}
                    dockedDesktop={!isMobile && !focusMode}
                  />
                </div>
                <UserMenuDropdown user={user} compact signOutAction={signOutAction} />
              </div>
            </div>
            <ReadingProgressBar scrollRef={scrollRef} />
          </header>
        )}

        {focusMode && (
          <StudyClock
            className="fixed right-4 top-3 z-40"
            status={study.status}
            pauseReason={study.pauseReason}
            busy={study.busy}
            sessionSeconds={study.sessionSeconds}
            chapterTotalSeconds={study.chapterTotalSeconds}
            estimatedMinutes={estimatedMinutes}
            onStart={study.start}
            onPause={study.pause}
            onResume={study.resume}
            onStop={study.stop}
          />
        )}

        {focusMode && <FocusProgressBar scrollRef={scrollRef} />}

        <div className="flex min-h-0 flex-1">
          <ChapterSidebar
            courseTitle={courseTitle}
            courseSlug={courseSlug}
            modules={modules}
            moduleVersions={moduleVersions}
            currentChapterSlug={chapterSlug}
            collapsed={leftCollapsed}
            onToggle={() => setLeftCollapsed(!leftCollapsed)}
            mobileSheet={isMobile || focusMode}
          />

          <div className="flex min-w-0 flex-1 overflow-hidden">
            <main
              ref={scrollRef}
              className={cn(
                "flex-1 overflow-y-auto",
                focusMode ? "px-4 pt-10 pb-24 sm:px-8 lg:px-16" : "px-4 pt-8 pb-24 sm:px-6 lg:px-10"
              )}
            >
              {/* ~70 characters per line at 18px: long chapters stay comfortable to read. */}
              <EarlierAnswersProvider chapterId={chapterId}>
              <div className="mx-auto max-w-[40rem]">
                <header className={cn(heroVideo && readerMode !== "QUIZ" ? "mb-6" : "mb-10", readerMode === "QUIZ" && "sr-only")}>
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-mono text-xs tabular-nums text-muted-foreground">{lessonLabel}</p>
                    <div className="flex items-center gap-1">
                      {readerMode !== "QUIZ" ? <ReadAloudTrigger /> : null}
                      {prev ? <EarlierAnswersButton /> : null}
                      <ReportIssueDialog
                        courseId={courseId}
                        chapterId={chapterId}
                        chapterTitle={chapterTitle}
                      />
                    </div>
                  </div>
                  <h1 className="mt-2 text-[1.75rem] font-bold leading-tight tracking-tight text-foreground text-balance sm:text-[2.125rem]">
                    {chapterTitle}
                  </h1>
                  {projectGoal && readerMode !== "QUIZ" ? (
                    <details className="mt-4 border border-border bg-card px-4 py-3 text-base leading-6 text-muted-foreground">
                      <summary className="cursor-pointer font-medium text-foreground">Project overview</summary>
                      <p className="mt-2">{projectGoal.trim().replace(/\.+$/, "")}.</p>
                    </details>
                  ) : null}
                  {variant && readerMode !== "QUIZ" ? (
                    <p className="mt-2 bg-secondary px-4 py-3 text-base leading-6 text-muted-foreground">
                      <span className="font-medium text-foreground/80">You are building: </span>
                      {variant.productName} ({variant.label.toLowerCase()} variant)
                    </p>
                  ) : null}
                  {isGateChapter && readerMode !== "QUIZ" ? (
                    <p className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border bg-secondary px-3 py-2 text-sm text-foreground">
                      <span className="text-xs font-semibold uppercase tracking-widest text-primary">
                        Module gate
                      </span>
                      <span className="text-muted-foreground">
                        {nextLocked
                          ? "Check every item and answer the learning log. The next chapter stays locked until both are saved."
                          : "Check every item and answer the learning log to complete this gate chapter."}
                      </span>
                    </p>
                  ) : null}
                  {checkpointsTotal > 0 && (
                    <p className="mt-3 font-mono text-xs tabular-nums text-muted-foreground md:hidden">
                      {chapterComplete
                        ? "All checkpoints complete"
                        : `${checkpointsCompleted}/${checkpointsTotal} checkpoints`}
                    </p>
                  )}
                </header>
              </div>

              {heroVideo && readerMode !== "QUIZ" ? (
                <div className="mx-auto mb-8 w-full max-w-[40rem]">
                  {heroVideo}
                </div>
              ) : null}

              <div className="mx-auto max-w-[40rem]">
                {/* Outside the header so its small player can stay pinned while the chapter scrolls. */}
                {narration && readerMode !== "QUIZ" ? (
                  <ChapterAudio
                    className="-mt-4 mb-8"
                    src={narration.src}
                    minutes={narration.minutes}
                    bytes={narration.bytes}
                    title={chapterTitle}
                    scrollRef={scrollRef}
                    articleRef={articleRef}
                  />
                ) : null}

                <ChapterLinkProvider courseSlug={courseSlug} modules={modules}>
                  <LearningLogProvider chapterId={chapterId} initialAnswers={learningLogAnswers}>
                    <ChecklistProvider chapterId={chapterId} initialChecks={checklistState}>
                      <article
                        ref={articleRef}
                        className={cn(
                          "prose prose-neutral max-w-none",
                          "prose-headings:scroll-mt-20 prose-headings:font-semibold prose-headings:tracking-tight prose-headings:text-foreground prose-headings:text-balance",
                          "prose-h2:mt-14 prose-h2:mb-5 prose-h2:border-b prose-h2:border-border prose-h2:pb-2.5 prose-h2:text-[1.5rem] prose-h2:leading-snug prose-h2:first:mt-0",
                          "prose-h3:mt-10 prose-h3:mb-3 prose-h3:text-[1.25rem] prose-h3:leading-snug",
                          "prose-p:my-5 prose-p:text-[1.0625rem] prose-p:leading-[1.8] sm:prose-p:text-[1.125rem] sm:prose-p:leading-[1.75]",
                          "prose-li:my-1.5 prose-li:text-[1.0625rem] prose-li:leading-[1.75] sm:prose-li:text-[1.125rem]",
                          "prose-a:font-medium prose-a:underline-offset-4 prose-a:decoration-foreground/30 hover:prose-a:decoration-foreground",
                          "prose-strong:font-semibold prose-strong:text-foreground",
                          "prose-code:rounded prose-code:bg-muted prose-code:px-1.5 prose-code:py-0.5 prose-code:text-[0.85em] prose-code:font-normal prose-code:before:content-none prose-code:after:content-none",
                          "prose-pre:max-w-none prose-pre:p-0 prose-pre:bg-transparent prose-pre:border-0",
                          "prose-figure:my-6",
                          "prose-blockquote:rounded-lg prose-blockquote:border-0 prose-blockquote:bg-secondary prose-blockquote:px-4 prose-blockquote:py-3 prose-blockquote:not-italic",
                          "prose-hr:border-border",
                          "prose-img:rounded-xl prose-img:border prose-img:border-border",
                          "prose-figure:my-8 prose-figcaption:text-center prose-figcaption:text-sm prose-figcaption:text-muted-foreground",
                          "prose-table:block prose-table:max-w-full prose-table:overflow-x-auto prose-th:whitespace-nowrap prose-td:align-top prose-td:text-sm"
                        )}
                      >
                        <HeadingNotesProvider chapterId={chapterId} notes={headingNotes}>
                          <PredictRevealProvider gate={predictGate} revealed={predictRevealed}>
                            {children}
                          </PredictRevealProvider>
                        </HeadingNotesProvider>
                      </article>
                    </ChecklistProvider>
                  </LearningLogProvider>
                </ChapterLinkProvider>

                {readerMode !== "QUIZ" ? (
                  <ChapterHighlights chapterId={chapterId} initialHighlights={highlights} articleRef={articleRef} focusMode={focusMode} focusHighlightId={focusHighlightId} />
                ) : null}

                {readerMode !== "QUIZ" ? (
                  <AskChapterPanel dockedDesktop={!isMobile && !focusMode} />
                ) : null}

                {!(focusMode && readerMode === "QUIZ") ? (
                  <ChapterNav
                    courseSlug={courseSlug}
                    prev={prev}
                    next={next}
                    nextLocked={nextLocked}
                    chapterId={chapterId}
                    chapterComplete={effectiveChapterComplete}
                    canMarkComplete={canMarkComplete}
                    checkpointsCompleted={checkpointsCompleted}
                    checkpointsTotal={checkpointsTotal}
                    nextHref={next ? `/courses/${courseSlug}/${next.slug}` : undefined}
                    nextTitle={next?.title}
                    reflectionPending={reflectionPending}
                    courseCompleted={courseCompletedCount}
                    courseTotal={courseTotalCount}
                    recap={recap}
                  />
                ) : null}

                <div className="mt-4 flex items-center justify-between gap-3">
                  {prevHref || nextHref ? (
                    <p className="hidden text-xs text-muted-foreground md:block">
                      Tip: press{" "}
                      {prevHref ? (
                        <>
                          <Kbd>[</Kbd> for the previous chapter
                        </>
                      ) : null}
                      {prevHref && nextHref ? " and " : null}
                      {nextHref ? (
                        <>
                          <Kbd>]</Kbd> for the next
                          {prevHref ? null : " chapter"}
                        </>
                      ) : null}
                      .
                    </p>
                  ) : (
                    <span />
                  )}
                  <div className="ml-auto">
                    <ReportIssueDialog
                      courseId={courseId}
                      chapterId={chapterId}
                      chapterTitle={chapterTitle}
                    />
                  </div>
                </div>
              </div>
              </EarlierAnswersProvider>
            </main>

            <ChapterRightRail
              headings={headings}
              rightCollapsed={rightCollapsed}
              onToggle={() => setRightCollapsed(!rightCollapsed)}
              isMobile={isMobile}
              focusMode={focusMode}
            />
          </div>
        </div>

        {focusMode && <ReaderFocusDock onExitFocus={() => void exitFocusMode()} />}
        {readerMode !== "QUIZ" ? <ChapterCheckpointModal /> : null}
        <ChapterReadAloudBar focusMode={focusMode} />
        <AskAiFloating focusMode={focusMode} dockedDesktop={!isMobile && !focusMode} />
        <CourseRatingPrompt
          courseSlug={courseSlug}
          courseTitle={courseTitle}
          shouldPrompt={promptCourseRating}
        />
        <ChapterCompleteCelebrationModal
          open={tutorCelebrationOpen}
          onClose={() => setTutorCelebrationOpen(false)}
          courseSlug={courseSlug}
          recap={recap}
          courseCompleted={courseCompletedCount}
          courseTotal={courseTotalCount}
          nextHref={nextLocked && !effectiveChapterComplete ? undefined : nextChapterHref}
          nextTitle={next?.title}
        />
        <CourseRatingModal
          open={tutorRatingOpen}
          onClose={() => setTutorRatingOpen(false)}
          courseSlug={courseSlug}
          courseTitle={courseTitle}
          initialRating={myCourseRating?.rating ?? 0}
          initialReview={myCourseRating?.review ?? ""}
          dismissLabel="Cancel"
          onSubmitted={() => router.refresh()}
        />
        <ReportIssueDialog
          courseId={courseId}
          chapterId={chapterId}
          chapterTitle={chapterTitle}
          open={tutorReportOpen}
          onOpenChange={setTutorReportOpen}
          hideTrigger
        />
      </ReaderShellFade>
    </div>
    </ChapterReadAloudProvider>
    </AskChapterProvider>
  );
}
