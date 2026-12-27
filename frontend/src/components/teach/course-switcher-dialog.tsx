"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  BookOpenText,
  Check,
  CircleHelp,
  LibraryBig,
  MessageSquareText,
  Search,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isSafeAssetUrl } from "@/shared/lib/asset-url";
import type { MentorSidebarCourse } from "@/components/teach/mentor-workspace-sidebar";

type StatusFilter = "ALL" | "PUBLISHED" | "DRAFT" | "ATTENTION";

const STATUS_ORDER: Record<string, number> = {
  PUBLISHED: 0,
  DRAFT: 1,
  ARCHIVED: 2,
};

export function courseCoverSrc(course: Pick<MentorSidebarCourse, "coverUrl" | "slug">): string {
  if (course.coverUrl && isSafeAssetUrl(course.coverUrl)) {
    return course.coverUrl;
  }
  if (course.slug.includes("multi-vendor")) {
    return "/showcase/multi-vendor-marketplace/freshmarket-marketplace-hd.png";
  }
  if (course.slug.includes("ticket")) {
    return "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1200&q=80";
  }
  return "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1200&q=80";
}

function statusLabel(status: string): string {
  const upper = status.toUpperCase();
  if (upper === "PUBLISHED") return "Published";
  if (upper === "ARCHIVED") return "Archived";
  return "Draft";
}

export function CourseSwitcherDialog(props: {
  open: boolean;
  onClose: () => void;
  courses: MentorSidebarCourse[];
  activeCourseSlug: string | null;
  onSelectCourse: (course: MentorSidebarCourse) => void;
  onViewAllCourses: () => void;
  allCoursesLabel?: string;
}) {
  if (!props.open) return null;
  return <CourseSwitcherDialogBody {...props} />;
}

function CourseSwitcherDialogBody({
  onClose,
  courses,
  activeCourseSlug,
  onSelectCourse,
  onViewAllCourses,
  allCoursesLabel,
}: {
  open: boolean;
  onClose: () => void;
  courses: MentorSidebarCourse[];
  activeCourseSlug: string | null;
  onSelectCourse: (course: MentorSidebarCourse) => void;
  onViewAllCourses: () => void;
  allCoursesLabel?: string;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [highlightIndex, setHighlightIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    let published = 0;
    let draft = 0;
    let attention = 0;
    for (const c of courses) {
      const upper = c.status.toUpperCase();
      if (upper === "PUBLISHED") published += 1;
      else if (upper === "DRAFT") draft += 1;
      if (c.pendingReviews > 0 || c.openHelpRequests > 0) attention += 1;
    }
    return { all: courses.length, published, draft, attention };
  }, [courses]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = courses.filter((course) => {
      if (filter === "PUBLISHED" && course.status.toUpperCase() !== "PUBLISHED") return false;
      if (filter === "DRAFT" && course.status.toUpperCase() !== "DRAFT") return false;
      if (filter === "ATTENTION" && course.pendingReviews === 0 && course.openHelpRequests === 0) return false;
      if (!q) return true;
      return (
        course.title.toLowerCase().includes(q) ||
        course.slug.toLowerCase().includes(q) ||
        course.status.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (a.slug === activeCourseSlug) return -1;
      if (b.slug === activeCourseSlug) return 1;
      const statusDiff =
        (STATUS_ORDER[a.status.toUpperCase()] ?? 3) -
        (STATUS_ORDER[b.status.toUpperCase()] ?? 3);
      if (statusDiff !== 0) return statusDiff;
      return a.title.localeCompare(b.title);
    });
  }, [courses, query, filter, activeCourseSlug]);

  const safeHighlightIndex =
    filtered.length === 0 ? 0 : Math.min(highlightIndex, filtered.length - 1);

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-course-index="${safeHighlightIndex}"]`
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [safeHighlightIndex]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setHighlightIndex((prev) =>
          filtered.length === 0 ? 0 : (prev + 1) % filtered.length
        );
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setHighlightIndex((prev) =>
          filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length
        );
      } else if (event.key === "Enter" && filtered[safeHighlightIndex]) {
        event.preventDefault();
        onSelectCourse(filtered[safeHighlightIndex]);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filtered, safeHighlightIndex, onClose, onSelectCourse]);

  const filterTabs: { id: StatusFilter; label: string; count: number }[] = [
    { id: "ALL", label: "All", count: counts.all },
    { id: "PUBLISHED", label: "Published", count: counts.published },
    { id: "DRAFT", label: "Drafts", count: counts.draft },
    ...(counts.attention > 0
      ? [{ id: "ATTENTION" as const, label: "Needs attention", count: counts.attention }]
      : []),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-foreground/30 px-4 pt-[10vh] backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Switch course"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-card shadow-xl">
        {/* Search header */}
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlightIndex(0);
            }}
            placeholder="Search your courses by title..."
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
            aria-label="Search courses"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setHighlightIndex(0);
                inputRef.current?.focus();
              }}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            Esc
          </button>
        </div>

        {/* Filter pills */}
        {courses.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/25 px-4 py-2">
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFilter(tab.id);
                    setHighlightIndex(0);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "tabular-nums text-[10px]",
                      active ? "text-background/80" : "text-muted-foreground"
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Course list with thumbnails */}
        <div ref={listRef} className="max-h-[min(26rem,58dvh)] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                {courses.length === 0 ? "No courses yet" : "No matching courses"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {courses.length === 0
                  ? "Create your first course from My courses to start building."
                  : `Nothing matched "${query.trim() || filter.toLowerCase()}".`}
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {filtered.map((course, idx) => {
                const isCurrent = course.slug === activeCourseSlug;
                const isHighlighted = idx === safeHighlightIndex;
                const cover = courseCoverSrc(course);

                return (
                  <button
                    key={course.id}
                    type="button"
                    data-course-index={idx}
                    onMouseEnter={() => setHighlightIndex(idx)}
                    onClick={() => {
                      onSelectCourse(course);
                      onClose();
                    }}
                    className={cn(
                      "group flex w-full items-center gap-3.5 rounded-lg border px-2.5 py-2 text-left outline-none transition-colors",
                      isHighlighted
                        ? "border-border bg-muted/80 text-foreground"
                        : "border-transparent bg-transparent text-foreground hover:bg-muted/40"
                    )}
                  >
                    <span className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
                      <Image
                        unoptimized
                        src={cover}
                        alt=""
                        fill
                        sizes="80px"
                        className="object-cover"
                      />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {course.title}
                        </span>
                        {isCurrent ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            <Check className="size-2.5" aria-hidden />
                            Current
                          </span>
                        ) : (
                          <span className="shrink-0 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            {statusLabel(course.status)}
                          </span>
                        )}
                      </span>

                      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <BookOpenText className="size-3" aria-hidden />
                          {course.chapterCount} ch
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="size-3" aria-hidden />
                          {course.learnerCount} {course.learnerCount === 1 ? "learner" : "learners"}
                        </span>
                        {course.pendingReviews > 0 ? (
                          <span className="inline-flex items-center gap-1 font-medium text-primary">
                            <MessageSquareText className="size-3" aria-hidden />
                            {course.pendingReviews} to check
                          </span>
                        ) : null}
                        {course.openHelpRequests > 0 ? (
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            <CircleHelp className="size-3 text-primary" aria-hidden />
                            {course.openHelpRequests} help
                          </span>
                        ) : null}
                      </span>
                    </span>

                    <ArrowRight
                      className={cn(
                        "size-4 shrink-0 transition-opacity",
                        isHighlighted ? "text-primary opacity-100" : "opacity-0"
                      )}
                      aria-hidden
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
          <button
            type="button"
            onClick={() => {
              onViewAllCourses();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium text-foreground transition-colors hover:bg-muted"
          >
            <LibraryBig className="size-3.5 text-muted-foreground" aria-hidden />
            {allCoursesLabel ?? `Manage all courses (${courses.length})`}
          </button>
          <span className="hidden items-center gap-2 text-[11px] sm:inline-flex">
            <span>↑↓ move</span>
            <span>·</span>
            <span>↵ open</span>
            <span>·</span>
            <span>esc close</span>
          </span>
        </div>
      </div>
    </div>
  );
}
