"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Archive, ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * My learning header and view switcher with an icon-only Archived toggle on the heading row.
 */
export function MyCoursesTabs({
  initialTab,
  activeCount,
  archivedCount,
  subHeader,
  activeContent,
  archivedContent,
}: {
  initialTab: "active" | "archived";
  activeCount: number;
  archivedCount: number;
  subHeader?: ReactNode;
  activeContent: ReactNode;
  archivedContent: ReactNode;
}) {
  const [tab, setTab] = useState<"active" | "archived">(initialTab);
  const showingArchived = tab === "archived";
  const toggleLabel = showingArchived ? "Back to My learning" : `Archived courses (${archivedCount})`;

  return (
    <>
      <header>
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-[32px] leading-tight tracking-[-0.035em] sm:text-[40px]">My learning</h1>
          <button
            type="button"
            aria-pressed={showingArchived}
            aria-label={toggleLabel}
            title={toggleLabel}
            onClick={() => setTab((current) => (current === "archived" ? "active" : "archived"))}
            className={cn(
              "relative inline-flex size-10 shrink-0 items-center justify-center rounded-xl border transition-colors",
              showingArchived
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Archive className="size-4" aria-hidden />
            {archivedCount > 0 ? (
              <span
                aria-hidden
                className={cn(
                  "absolute -top-1.5 -right-1.5 inline-flex min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-5 tabular-nums",
                  showingArchived
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card text-foreground"
                )}
              >
                {archivedCount}
              </span>
            ) : null}
          </button>
        </div>
        <p className="mt-2 max-w-2xl text-lg text-muted-foreground">
          Pick up where you left off, review your lessons, or open a course you have joined.
        </p>
      </header>

      {subHeader}

      <div className="mt-8">
        {!showingArchived ? (
          activeCount > 0 ? (
            activeContent
          ) : (
            <div className="flex flex-col items-center rounded-2xl border border-border bg-card px-6 py-12 text-center">
              <Archive className="size-8 text-muted-foreground/60" aria-hidden />
              <h2 className="mt-3 text-lg font-semibold tracking-tight">All your courses are archived</h2>
              <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
                Your progress and access remain saved. Restore a course anytime from Archived, or explore a new one.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setTab("archived")}
                  className={buttonVariants({ variant: "default" })}
                >
                  View archived courses ({archivedCount})
                </button>
                <Link href="/catalog" className={buttonVariants({ variant: "outline" })}>
                  Browse courses
                </Link>
              </div>
            </div>
          )
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Archive className="size-4 text-muted-foreground" aria-hidden />
                <span>Archived ({archivedCount})</span>
              </div>
              <button
                type="button"
                onClick={() => setTab("active")}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" aria-hidden />
                Back to My learning
              </button>
            </div>

            {archivedCount > 0 ? (
              archivedContent
            ) : (
              <div className="flex flex-col items-center rounded-2xl border border-border bg-card px-6 py-12 text-center">
                <Archive className="size-8 text-muted-foreground/60" aria-hidden />
                <h2 className="mt-3 text-lg font-semibold tracking-tight">No archived courses</h2>
                <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
                  When you archive a course from the three-dots menu on any course card, it moves here while keeping your progress saved.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
