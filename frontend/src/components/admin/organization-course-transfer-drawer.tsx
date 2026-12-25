"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/app-toast";
import { transferOrganizationCourseAction } from "@/server/actions/admin/organizations";

type TransferCourse = { id: string; slug: string; title: string; instructorId: string; instructorEmail: string };
type Instructor = { userId: string; name: string | null; email: string };
const initialState = { ok: false, message: "" };

export function OrganizationCourseTransferDrawer({
  organizationId,
  organizationName,
  courses,
  instructors,
}: {
  organizationId: string;
  organizationName: string;
  courses: TransferCourse[];
  instructors: Instructor[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [state, formAction, pending] = useActionState(transferOrganizationCourseAction, initialState);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  useEffect(() => {
    if (!state.message) return;
    toast(state.message, state.ok ? "success" : "error");
    if (state.ok) {
      setSelected(new Set());
      setOpen(false);
    }
  }, [state]);

  const instructorById = useMemo(() => new Map(instructors.map((instructor) => [instructor.userId, instructor])), [instructors]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return courses;
    return courses.filter((course) => {
      const instructor = instructorById.get(course.instructorId);
      return course.title.toLowerCase().includes(needle)
        || course.slug.toLowerCase().includes(needle)
        || course.instructorEmail.toLowerCase().includes(needle)
        || (instructor?.name ?? "").toLowerCase().includes(needle);
    });
  }, [courses, instructorById, query]);

  const grouped = useMemo(() => {
    const groups = new Map<string, TransferCourse[]>();
    for (const course of visible) groups.set(course.instructorId, [...(groups.get(course.instructorId) ?? []), course]);
    return [...groups.entries()];
  }, [visible]);

  function toggle(courseId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(courseId)) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
  }

  function openDrawer() {
    setQuery("");
    setSelected(new Set());
    setOpen(true);
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={openDrawer}>
        <ArrowRightLeft className="size-4" aria-hidden />
        Transfer courses
        <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">{courses.length}</span>
      </Button>

      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        aria-labelledby="organization-course-transfer-title"
        className="fixed inset-0 z-[70] m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-transparent p-0 text-foreground backdrop:bg-background/70 open:flex open:justify-end"
      >
        <form action={formAction} className="flex h-dvh w-full max-w-2xl flex-col border-l border-border bg-background shadow-2xl">
          <input type="hidden" name="organizationId" value={organizationId} />
          {[...selected].map((courseId) => <input key={courseId} type="hidden" name="courseIds" value={courseId} />)}

          <header className="flex items-start justify-between gap-4 border-b border-border bg-card px-5 py-4 sm:px-7">
            <div>
              <h2 id="organization-course-transfer-title" className="text-lg font-semibold">Transfer instructor courses</h2>
              <p className="mt-1 text-sm text-muted-foreground">Select only the courses you want to move into {organizationName}.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-xl p-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Close course transfer drawer">
              <X className="size-5" aria-hidden />
            </button>
          </header>

          <div className="border-b border-border bg-card px-5 py-3 sm:px-7">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search course or instructor…" aria-label="Search courses and instructors" className="h-11 pl-9" />
            </div>
            <div className="mt-3 flex items-center justify-between text-sm">
              <span className="font-medium">{selected.size} selected</span>
              <button type="button" onClick={() => setSelected(new Set())} disabled={selected.size === 0 || pending} className="rounded px-2 py-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50">Clear selection</button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {grouped.length === 0 ? <p className="px-6 py-14 text-center text-sm text-muted-foreground">No instructor courses match this search.</p> : grouped.map(([instructorId, group]) => {
              const instructor = instructorById.get(instructorId);
              return <section key={instructorId} aria-label={`Courses by ${instructor?.name ?? group[0]?.instructorEmail}`}>
                <h3 className="sticky top-0 z-10 border-y border-border bg-muted px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:px-7">{instructor?.name || group[0]?.instructorEmail}</h3>
                <ul className="divide-y divide-border">
                  {group.map((course) => <li key={course.id}>
                    <label className="flex min-h-16 cursor-pointer items-center gap-3 px-5 py-3 hover:bg-muted/40 sm:px-7">
                      <input type="checkbox" checked={selected.has(course.id)} onChange={() => toggle(course.id)} disabled={pending} className="size-4 shrink-0 accent-primary" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium leading-5">{course.title}</span>
                        <span className="mt-0.5 block truncate font-mono text-xs text-muted-foreground">{course.slug}</span>
                      </span>
                    </label>
                  </li>)}
                </ul>
              </section>;
            })}
          </div>

          <footer className="space-y-3 border-t border-border bg-card px-5 py-4 sm:px-7">
            <p className="text-xs text-muted-foreground">Existing enrollments and learner progress stay with each course. If any selected course has unpaid instructor earnings, the whole transfer is stopped.</p>
            {state.message && !state.ok ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Close</Button>
              <Button type="submit" loading={pending} disabled={selected.size === 0 || pending}>Transfer {selected.size} selected</Button>
            </div>
          </footer>
        </form>
      </dialog>
    </>
  );
}
