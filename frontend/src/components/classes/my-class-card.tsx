"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  LogOut,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { CourseCover } from "@/components/learn/course-cover";
import { DateRange, LocalDate } from "@/components/classes/local-date";
import { apiFetch } from "@/lib/api-client";
import { ENROLLMENT_LABEL, coursePriceLabel, errorText, percentLabel } from "@/lib/classes";
import { organizationHref } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import type { MyClass, MyClassCourse } from "@/shared/api/classes";

const DUE_SOON_WINDOW_MS = 72 * 60 * 60 * 1000;

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function courseStatusClass(state: MyClassCourse["state"]): string {
  switch (state) {
    case "payment-required":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    case "completed":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "active":
      return "border-[#2434E0]/25 bg-[#2434E0]/10 text-[#2434E0] dark:text-[#93A3FF]";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function CourseRow({
  course,
  nowMs,
}: {
  course: MyClassCourse;
  nowMs: number;
}) {
  const enrolled = course.state === "active" || course.state === "completed";
  const actionLabel = enrolled
    ? course.state === "completed"
      ? "Open course"
      : "Continue course"
    : course.state === "payment-required"
      ? "Complete payment"
      : "Open course";
  const pct = Math.max(0, Math.min(100, course.percentComplete));

  return (
    <div className="rounded-xl border border-border/80 bg-muted/15 p-4 transition-colors hover:bg-muted/25">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <CourseCover
          coverUrl={course.coverUrl}
          title={course.title}
          aspect="thumb"
          className="h-20 w-full shrink-0 rounded-lg border border-border/60 sm:h-20 sm:w-32"
        />

        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
                <Link
                  href={enrolled ? `/courses/${course.slug}` : `/catalog/${course.slug}`}
                  className="hover:text-[#2434E0] hover:underline"
                >
                  {course.title}
                </Link>
              </h3>
            </div>
            <span
              className={cn(
                "inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
                courseStatusClass(course.state),
              )}
            >
              {ENROLLMENT_LABEL[course.state]}
            </span>
          </div>

          {enrolled ? (
            <div className="flex items-center gap-3">
              <div
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label={`${course.title} completion`}
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-[#2434E0] transition-[width] duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">
                {percentLabel(course.percentComplete)}
              </span>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {course.state === "payment-required"
                ? `Checkout incomplete. ${coursePriceLabel(course)}.`
                : `Not started. ${coursePriceLabel(course)}.`}
            </p>
          )}

          {course.dueDates.length > 0 ? (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {course.dueDates.map((due) => {
                const dueMs = new Date(due.dueAt).getTime();
                const overdue = !due.done && dueMs < nowMs;
                const dueSoon = !due.done && !overdue && dueMs - nowMs <= DUE_SOON_WINDOW_MS;
                return (
                  <li
                    key={due.moduleId}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs",
                      due.done
                        ? "border-emerald-500/25 bg-emerald-500/5 text-muted-foreground"
                        : overdue
                          ? "border-destructive/30 bg-destructive/5 text-destructive"
                          : dueSoon
                            ? "border-amber-500/30 bg-amber-500/5 text-foreground"
                            : "border-border/70 bg-card text-foreground",
                    )}
                  >
                    {due.done ? (
                      <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" aria-hidden />
                    ) : overdue ? (
                      <AlertCircle className="size-3.5 shrink-0 text-destructive" aria-hidden />
                    ) : (
                      <Clock className={cn("size-3.5 shrink-0", dueSoon ? "text-amber-600" : "text-muted-foreground")} aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate font-medium">{due.title}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {due.done ? "Done" : overdue ? "Overdue" : <LocalDate iso={due.dueAt} />}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Link
              href={enrolled ? `/courses/${course.slug}` : `/catalog/${course.slug}`}
              className={buttonVariants({
                size: "sm",
                variant: enrolled && course.state !== "completed" ? "default" : "outline",
                className: enrolled && course.state !== "completed" ? "bg-[#2434E0] text-white hover:bg-[#2434E0]/90" : undefined,
              })}
            >
              <span>{actionLabel}</span>
              <ArrowRight className="ml-1 size-3.5" aria-hidden />
            </Link>
            {enrolled ? (
              <Link
                href={`/courses/${course.slug}`}
                className="px-2 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Syllabus
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function MyClassCard({ item }: { item: MyClass }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [nowMs] = useState(() => Date.now());

  const isCompany = item.organization?.type === "COMPANY";
  const allCompleted = item.courses.length > 0 && item.courses.every((course) => course.state === "completed");
  const hasEnrolled = item.courses.some((course) => course.state === "active" || course.state === "completed");

  let overdueCount = 0;
  let dueSoonCount = 0;
  for (const course of item.courses) {
    for (const due of course.dueDates) {
      if (due.done) continue;
      const dueMs = new Date(due.dueAt).getTime();
      if (dueMs < nowMs) overdueCount += 1;
      else if (dueMs - nowMs <= DUE_SOON_WINDOW_MS) dueSoonCount += 1;
    }
  }

  const classStatus = overdueCount > 0
    ? {
        label: `${overdueCount} overdue`,
        className: "border-destructive/30 bg-destructive/10 text-destructive",
        icon: AlertCircle,
      }
    : dueSoonCount > 0
      ? {
          label: `${dueSoonCount} due soon`,
          className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
          icon: Clock,
        }
      : allCompleted && hasEnrolled
        ? {
            label: "Completed",
            className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
            icon: CheckCircle2,
          }
        : {
            label: "On track",
            className: "border-[#2434E0]/25 bg-[#2434E0]/10 text-[#2434E0] dark:text-[#93A3FF]",
            icon: CheckCircle2,
          };
  const StatusIcon = classStatus.icon;

  async function handleLeave() {
    setLeaving(true);
    setLeaveError(null);
    try {
      await apiFetch<void>(`/api/v1/classes/${encodeURIComponent(item.id)}/leave`, { method: "POST" });
      router.refresh();
    } catch (error) {
      setLeaveError(errorText(error));
      setLeaving(false);
    }
  }

  return (
    <li className="overflow-hidden rounded-2xl border border-border bg-card">
      {/* Header Band */}
      <div className="flex flex-col gap-3 border-b border-border/80 bg-muted/20 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-foreground sm:text-xl">
              {item.name}
            </h2>
            {item.organization ? (
              <Link
                href={organizationHref(item.organization.id)}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-[#2434E0]/40 hover:text-[#2434E0]"
              >
                {isCompany ? (
                  <Building2 className="size-3 text-[#2434E0]" aria-hidden />
                ) : (
                  <GraduationCap className="size-3 text-[#2434E0]" aria-hidden />
                )}
                <span>{item.organization.name}</span>
              </Link>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {item.teacherName ? (
              <span className="inline-flex items-center gap-1.5 text-foreground">
                <Avatar className="size-5 border border-border">
                  {item.teacherImage ? <AvatarImage src={item.teacherImage} alt={item.teacherName} /> : null}
                  <AvatarFallback className="bg-[#2434E0]/10 text-[9px] font-semibold text-[#2434E0]">
                    {initialsFor(item.teacherName)}
                  </AvatarFallback>
                </Avatar>
                <span className="font-medium">{item.teacherName}</span>
              </span>
            ) : null}
            {item.startsAt || item.endsAt ? (
              <span className="inline-flex items-center gap-1">
                <Calendar className="size-3" aria-hidden />
                <DateRange startsAt={item.startsAt} endsAt={item.endsAt} />
              </span>
            ) : null}
            <span>
              {item.courses.length} {item.courses.length === 1 ? "course" : "courses"}
            </span>
          </div>
        </div>

        <Badge
          variant="outline"
          className={cn("inline-flex shrink-0 items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-xs font-medium sm:self-center", classStatus.className)}
        >
          <StatusIcon className="size-3.5" aria-hidden />
          <span>{classStatus.label}</span>
        </Badge>
      </div>

      {/* Course list */}
      <div className="space-y-3 p-5">
        {item.courses.length > 0 ? (
          item.courses.map((course) => <CourseRow key={course.id} course={course} nowMs={nowMs} />)
        ) : (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
            No published courses assigned in this {isCompany ? "team" : "class"} yet.
          </p>
        )}
      </div>

      {/* Card Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/10 px-5 py-3">
        {item.organization ? (
          <Link
            href={organizationHref(item.organization.id)}
            className="text-xs font-medium text-[#2434E0] hover:underline"
          >
            Open {item.organization.name} portal
          </Link>
        ) : (
          <span className="text-xs text-muted-foreground">Joined cohort</span>
        )}

        <div className="flex items-center gap-2">
          {leaveError ? (
            <span role="alert" className="text-xs text-destructive">
              {leaveError}
            </span>
          ) : null}
          {confirming ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Leave this {isCompany ? "team" : "class"}?</span>
              <Button type="button" size="sm" variant="destructive" disabled={leaving} onClick={handleLeave}>
                {leaving ? "Leaving..." : "Leave"}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={leaving} onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
            >
              <LogOut className="size-3" aria-hidden />
              <span>Leave {isCompany ? "team" : "class"}</span>
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
