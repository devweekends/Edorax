"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { coursePriceLabel } from "@/lib/classes";
import type { ClassCourseRef } from "@/shared/api/classes";

const SEARCH_FROM = 6;

export function CoursePicker({
  options,
  selected,
  onChange,
  idPrefix,
}: {
  options: ClassCourseRef[];
  selected: string[];
  onChange: (ids: string[]) => void;
  idPrefix: string;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = needle ? options.filter((course) => course.title.toLowerCase().includes(needle)) : options;

  if (options.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        You have no published courses yet. Publish a course first, then add it to a class.
      </p>
    );
  }

  const toggle = (id: string, on: boolean) =>
    onChange(on ? [...selected, id] : selected.filter((x) => x !== id));

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= selected.length) return;
    const next = [...selected];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    onChange(next);
  };

  const byId = new Map(options.map((c) => [c.id, c]));

  return (
    <div className="space-y-3">
      {options.length > SEARCH_FROM ? (
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search your courses"
          aria-label="Search your courses"
          className="h-10"
        />
      ) : null}
      <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {shown.map((course) => {
          const id = `${idPrefix}-${course.id}`;
          return (
            <li key={course.id}>
              <label
                htmlFor={id}
                className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50"
              >
                <Checkbox
                  id={id}
                  checked={selected.includes(course.id)}
                  onCheckedChange={(checked) => toggle(course.id, checked === true)}
                />
                <span className="min-w-0 flex-1 truncate font-medium">{course.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{coursePriceLabel(course)}</span>
              </label>
            </li>
          );
        })}
        {shown.length === 0 ? (
          <li className="px-3 py-3 text-sm text-muted-foreground">No course matches that search.</li>
        ) : null}
      </ul>

      {selected.length > 1 ? (
        <div className="rounded-lg border border-border bg-muted/20 p-3">
          <p className="text-xs font-medium text-foreground">
            Course order ({selected.length} selected)
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Students can study these courses in parallel. Order sets the recommended path shown on their class card.
          </p>
          <ul className="mt-2 divide-y divide-border/70 rounded-md border border-border bg-background">
            {selected.map((courseId, idx) => {
              const course = byId.get(courseId);
              if (!course) return null;
              return (
                <li key={courseId} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid size-5 shrink-0 place-items-center rounded bg-muted font-medium tabular-nums text-muted-foreground">
                      {idx + 1}
                    </span>
                    <span className="truncate font-medium text-foreground">{course.title}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => move(idx, -1)}
                      aria-label={`Move ${course.title} up`}
                      className="grid size-6 place-items-center rounded border border-border bg-background text-muted-foreground hover:text-foreground disabled:opacity-40"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selected.length - 1}
                      onClick={() => move(idx, 1)}
                      aria-label={`Move ${course.title} down`}
                      className="grid size-6 place-items-center rounded border border-border bg-background text-muted-foreground hover:text-foreground disabled:opacity-40"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{selected.length} selected</p>
      )}
    </div>
  );
}
