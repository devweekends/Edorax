"use client";

import { Check } from "lucide-react";
import { COURSE_REVIEW_MAX_TAGS, COURSE_REVIEW_TAGS } from "@/shared/api/course-review-tags";
import { cn } from "@/lib/utils";

/**
 * Optional quick reasons on a course review. Tapping a chip toggles it; at most
 * COURSE_REVIEW_MAX_TAGS can be on, and the rest are disabled until one is removed.
 * The admin course analytics counts these exactly.
 */
export function CourseReviewTagPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const full = value.length >= COURSE_REVIEW_MAX_TAGS;

  function toggle(key: string) {
    onChange(value.includes(key) ? value.filter((entry) => entry !== key) : [...value, key]);
  }

  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="mb-1.5 text-xs font-medium text-foreground/80">
        What stood out? <span className="font-normal text-muted-foreground">(optional, up to {COURSE_REVIEW_MAX_TAGS})</span>
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {COURSE_REVIEW_TAGS.map((tag) => {
          const selected = value.includes(tag.key);
          return (
            <button
              key={tag.key}
              type="button"
              aria-pressed={selected}
              disabled={!selected && full}
              onClick={() => toggle(tag.key)}
              className={cn(
                "inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50",
                selected
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {selected ? <Check className="size-3" aria-hidden /> : null}
              {tag.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
