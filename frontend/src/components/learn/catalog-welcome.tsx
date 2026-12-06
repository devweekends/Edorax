import Link from "next/link";
import { ArrowRight, BookOpen, Clock3, FolderGit2, Sparkles } from "lucide-react";
import type { CatalogCourseSummary } from "@/shared/api/catalog";
import { formatPriceCents } from "@/lib/format-price";
import { CourseCover } from "@/components/learn/course-cover";
import { Dot } from "@/components/brand/dot";
import { buttonVariants } from "@/components/ui/button";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import { selfEnrollInCourseAction } from "@/server/actions/enroll";
import { cn } from "@/lib/utils";

/**
 * The courses page right after the first-visit questions: one unmistakable starting course
 * with a clear explanation of why it matches, followed by more ranked courses in the area.
 */
export function CatalogWelcome({
  firstName,
  reason,
  main,
  more,
  areaLabel,
  summaryChips = [],
  children,
}: {
  firstName: string | null;
  reason: string;
  main: CatalogCourseSummary;
  more: number;
  areaLabel: string | null;
  /** Compact chips summarizing what the learner selected in the walkthrough. */
  summaryChips?: string[];
  /** The grid of the other courses, drawn by the catalog page. */
  children: React.ReactNode;
}) {
  const free = main.pricingType === "FREE";

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
      {/* Editorial header */}
      <header className="flex flex-col gap-5 border-b border-border pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-4">
          <div className="shrink-0 pt-0.5">
            <Dot mood="cheer" size={52} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Your starting plan</p>
            <h1 className="mt-1 font-heading text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-[32px]">
              {firstName ? `Picked for you, ${firstName}` : "Picked for you"}
            </h1>
            {summaryChips.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Based on your answers">
                {summaryChips.map((chip) => (
                  <span
                    key={chip}
                    className="inline-flex items-center rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <Link
          href="/catalog"
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-secondary sm:self-end"
        >
          <span>Browse all courses</span>
          <ArrowRight className="size-3.5 text-primary" aria-hidden />
        </Link>
      </header>

      {/* Hero featured recommendation */}
      <article className="mt-7 overflow-hidden rounded-xl border-2 border-primary bg-card text-card-foreground">
        <div className="grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          {/* Proper 16:9 cover on mobile, full-height cover on desktop */}
          <div className="relative aspect-video min-w-0 overflow-hidden bg-[#0A0F2C] lg:aspect-auto lg:min-h-[21rem]">
            <CourseCover
              coverUrl={main.coverUrl}
              title={main.title}
              aspect="video"
              className="size-full rounded-none lg:absolute lg:inset-0 lg:aspect-auto"
            />
            <div className="pointer-events-none absolute top-4 left-4">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#FFC933] px-2.5 py-1 text-xs font-bold tracking-tight text-[#0A0F2C] shadow-sm">
                <Sparkles className="size-3.5" aria-hidden />
                Best first step
              </span>
            </div>
          </div>

          <div className="flex flex-col justify-between p-6 sm:p-8">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span
                  className={cn(
                    "rounded-md px-2 py-0.5",
                    free ? "bg-ok-soft text-ok" : "bg-secondary text-foreground"
                  )}
                >
                  {free ? "Free" : formatPriceCents(main.priceCents, main.currency)}
                </span>
                {main.difficulty ? (
                  <span className="rounded-md bg-secondary px-2 py-0.5 capitalize text-foreground">
                    {main.difficulty.toLowerCase()}
                  </span>
                ) : null}
                {areaLabel ? (
                  <span className="text-muted-foreground">{areaLabel}</span>
                ) : null}
              </div>

              <h2 className="mt-3 font-heading text-xl font-bold leading-snug tracking-tight text-foreground sm:text-2xl">
                {main.title}
              </h2>

              <p className="mt-3.5 rounded-md border-l-2 border-primary bg-secondary/65 px-3.5 py-2.5 text-sm leading-relaxed text-foreground">
                {reason}
              </p>

              {main.description ? (
                <p className="mt-3.5 line-clamp-3 text-sm leading-6 text-muted-foreground">
                  {main.description}
                </p>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="size-3.5 text-primary" aria-hidden />
                  {main.chapterCount} {main.chapterCount === 1 ? "lesson" : "lessons"}
                </span>
                {main.estimatedHours ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock3 className="size-3.5 text-primary" aria-hidden />
                    {main.estimatedHours} {main.estimatedHours === 1 ? "hour" : "hours"}
                  </span>
                ) : null}
                {main.projectGoal ? (
                  <span className="inline-flex items-center gap-1.5 text-foreground">
                    <FolderGit2 className="size-3.5 text-primary" aria-hidden />
                    Ends with a real project
                  </span>
                ) : null}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border/80 pt-5">
              {free ? (
                <form action={selfEnrollInCourseAction}>
                  <input type="hidden" name="courseId" value={main.id} />
                  <input type="hidden" name="courseSlug" value={main.slug} />
                  <input type="hidden" name="returnTo" value={`/courses/${main.slug}?start=1`} />
                  <PendingSubmitButton
                    size="lg"
                    pendingLabel="Starting…"
                    className="min-h-11 px-6 font-semibold"
                  >
                    Start lesson 1
                    <ArrowRight className="size-4" aria-hidden />
                  </PendingSubmitButton>
                </form>
              ) : (
                <Link
                  href={`/catalog/${main.slug}`}
                  className={cn(buttonVariants({ size: "lg" }), "min-h-11 px-6 font-semibold")}
                >
                  See the course
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              )}
              <Link
                href={`/catalog/${main.slug}`}
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "min-h-11 px-5")}
              >
                What is inside
              </Link>
            </div>
          </div>
        </div>
      </article>

      {more > 0 ? (
        <section aria-labelledby="welcome-more" className="mt-12">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 id="welcome-more" className="font-heading text-lg font-bold tracking-tight sm:text-xl">
                {areaLabel ? `More ${areaLabel} courses` : "More courses to try"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ranked from your answers. You can start any of these whenever you are ready.
              </p>
            </div>
            <Link href="/catalog" className="text-sm font-medium text-primary hover:underline">
              See full catalog
            </Link>
          </div>
          {children}
        </section>
      ) : null}
    </div>
  );
}
