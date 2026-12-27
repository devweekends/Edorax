"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { apiFetch } from "@/lib/api-client";
import { errorText, fromLocalInput, toLocalInput } from "@/lib/classes";
import type { TeachClassDetail } from "@/shared/api/classes";

export function DueDatesPanel({ detail }: { detail: TeachClassDetail }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const course of detail.courses) for (const mod of course.modules) initial[mod.id] = toLocalInput(mod.dueAt);
    return initial;
  });
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const items = Object.entries(values).map(([moduleId, value]) => ({
        moduleId,
        dueAt: fromLocalInput(value),
      }));
      await apiFetch(`/api/v1/teach/classes/${encodeURIComponent(detail.id)}/due-dates`, {
        method: "PUT",
        json: { items },
      });
      setSaved(true);
      router.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const change = (id: string, value: string) => {
    setSaved(false);
    setValues((current) => ({ ...current, [id]: value }));
  };

  if (detail.courses.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Add a course to this class in Settings, then set due dates here.
      </p>
    );
  }

  const visibleCourses =
    courseFilter === "all"
      ? detail.courses
      : detail.courses.filter((c) => c.id === courseFilter);

  return (
    <section aria-label="Due dates" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Set module deadlines in your local time zone. Clear any box to remove its deadline.
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          {detail.courses.length > 1 ? (
            <select
              aria-label="Filter courses"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none"
            >
              <option value="all">All courses ({detail.courses.length})</option>
              {detail.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          ) : null}
          {saved ? (
            <span role="status" className="text-xs font-medium text-muted-foreground">
              Saved
            </span>
          ) : null}
          <Button type="button" size="sm" loading={busy} disabled={busy} onClick={() => void save()}>
            Save due dates
          </Button>
        </div>
      </div>

      {visibleCourses.map((course, courseIndex) => (
        <div key={course.id} className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)]">
          <div className="flex items-center justify-between border-b border-border/70 bg-muted/30 px-4 py-3">
            <div className="flex items-center gap-2">
              {detail.courses.length > 1 ? (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Course {courseIndex + 1}
                </span>
              ) : null}
              <h2 className="text-sm font-semibold text-foreground">{course.title}</h2>
            </div>
            <span className="text-xs text-muted-foreground">
              {course.modules.length} {course.modules.length === 1 ? "module" : "modules"}
            </span>
          </div>
          {course.modules.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">This course has no modules yet.</p>
          ) : (
            <ul className="divide-y divide-border/70">
              {course.modules.map((mod, idx) => {
                const raw = values[mod.id] ?? "";
                const parsed = raw ? new Date(raw) : null;
                const isPast = parsed && !Number.isNaN(parsed.getTime()) && parsed.getTime() < Date.now();
                return (
                  <li
                    key={mod.id}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-7 shrink-0 place-items-center rounded-md border border-border bg-muted/40 text-xs font-medium tabular-nums text-muted-foreground">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <label htmlFor={`due-${mod.id}`} className="block truncate text-sm font-medium text-foreground">
                          {mod.title}
                        </label>
                        {raw ? (
                          <Badge variant={isPast ? "destructive" : "secondary"} className="mt-1 text-[10px]">
                            {isPast ? "Past due" : "Scheduled"}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">No deadline set</span>
                        )}
                      </div>
                    </div>

                    <DateTimePicker
                      id={`due-${mod.id}`}
                      value={raw}
                      onChange={(next) => change(mod.id, next)}
                      placeholder="Set deadline..."
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
