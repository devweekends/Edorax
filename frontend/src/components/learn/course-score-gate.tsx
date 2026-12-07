"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ChapterScoreForm } from "@/components/learn/chapter-score-form";
import { CourseScoreForm } from "@/components/learn/course-score-form";
import { cn } from "@/lib/utils";
import type { ScoreGate } from "@/shared/api/course-scores";

/**
 * Shown in place of a chapter until the learner has given the score they owe. The first time it is
 * the course score (before chapter 3); after that a quick score for the last two chapters, after
 * every second chapter. Saving reloads the page, which then opens the chapter. The first chapters
 * and chapters already finished stay open.
 */
export function CourseScoreGatePanel({
  courseSlug,
  chapterTitle,
  gate,
}: {
  courseSlug: string;
  chapterTitle: string;
  gate: ScoreGate;
}) {
  const router = useRouter();
  const chapters = gate.kind === "CHAPTERS";
  return (
    <div className="mx-auto w-full max-w-xl rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
      <div className="h-1.5 w-full rounded-t-2xl bg-primary" aria-hidden />
      <div className="p-5 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-yellow text-[#0a0f2c]">
            <Star className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide text-primary">{chapters ? "Quick chapter check" : "Quick course check"}</p>
            <h1 className="font-heading text-xl font-bold leading-tight tracking-tight text-foreground">
              {chapters ? "Score your last two chapters" : "Score this course so far"}
            </h1>
          </div>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {chapters ? (
            <>
              You just finished <span className="font-medium text-foreground">{gate.titles.join(" and ")}</span>.
            </>
          ) : (
            <>You have finished {gate.chaptersCompleted} chapters.</>
          )}{" "}
          Edorax is free, and your honest scores are how we make every course better for you and the learners after you. It takes
          under a minute, then {chapterTitle} opens. Chapters you have already opened stay open.
        </p>

        <div className="mt-5">
          {gate.kind === "CHAPTERS" ? (
            <ChapterScoreForm
              courseSlug={courseSlug}
              chapterId={gate.chapterId}
              quiz={gate.quiz}
              submitLabel="Save and continue"
              onSaved={() => router.refresh()}
              autoFocus
            />
          ) : (
            <CourseScoreForm
              courseSlug={courseSlug}
              submitLabel="Save and continue"
              onSaved={() => router.refresh()}
              autoFocus
            />
          )}
        </div>

        <div className="mt-4 flex flex-col items-center gap-2 border-t border-border pt-4 sm:flex-row sm:justify-center">
          {gate.continueFrom ? (
            <Link
              href={`/courses/${courseSlug}/${gate.continueFrom.slug}`}
              title={`Back to ${gate.continueFrom.title}`}
              className={cn(buttonVariants({ size: "sm", variant: "outline" }), "h-11 max-w-full rounded-full px-5 sm:h-8")}
            >
              {/* Long chapter titles used to run out of the card, because buttons do not wrap. */}
              <span className="min-w-0 truncate">Back to {gate.continueFrom.title}</span>
            </Link>
          ) : null}
          <Link
            href={`/courses/${courseSlug}`}
            className={cn(buttonVariants({ size: "sm", variant: "ghost" }), "h-11 rounded-full px-5 sm:h-8")}
          >
            Back to syllabus
          </Link>
        </div>
      </div>
    </div>
  );
}
