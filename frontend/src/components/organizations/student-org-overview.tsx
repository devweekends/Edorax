"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  LogOut,
  MessageCircleQuestion,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { CourseCover } from "@/components/learn/course-cover";
import { DateRange, LocalDate } from "@/components/classes/local-date";
import { apiFetch } from "@/lib/api-client";
import { countLabel, organizationErrorText, organizationHref, organizationRoleLabel } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import type { LearnerOrganizationTraining, OrgTrainingCourse } from "@/shared/api/learner-org-training";
import type { OrganizationDetail } from "@/shared/api/organizations";

const SHADE_PALETTE = [
  "bg-[#2434E0]",
  "bg-[#1E293B]",
  "bg-[#312E81]",
  "bg-[#0F766E]",
] as const;

function shadeFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return SHADE_PALETTE[Math.abs(hash) % SHADE_PALETTE.length]!;
}

function initialsFor(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function statusPill(overdueCount: number, dueSoonCount: number, percent: number) {
  if (overdueCount > 0) {
    return {
      label: `${overdueCount} overdue`,
      className: "border-destructive/30 bg-destructive/10 text-destructive",
      icon: AlertCircle,
    };
  }
  if (dueSoonCount > 0) {
    return {
      label: `${dueSoonCount} due soon`,
      className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
      icon: Clock,
    };
  }
  if (percent >= 100) {
    return {
      label: "Completed",
      className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      icon: CheckCircle2,
    };
  }
  return {
    label: "On track",
    className: "border-[#2434E0]/25 bg-[#2434E0]/10 text-[#2434E0] dark:text-[#93A3FF]",
    icon: CheckCircle2,
  };
}

function uniqueCourseStats(orgTraining: LearnerOrganizationTraining | null) {
  if (!orgTraining) return { total: 0, completed: 0 };
  const map = new Map<string, OrgTrainingCourse>();
  for (const cls of orgTraining.classes) {
    for (const c of cls.courses) map.set(c.id, c);
  }
  for (const c of orgTraining.directCourses) map.set(c.id, c);
  const all = [...map.values()];
  return {
    total: all.length,
    completed: all.filter((c) => c.completed || c.percentComplete >= 100).length,
  };
}

export function StudentOrgOverview({
  detail,
  viewerId,
  orgTraining,
}: {
  detail: OrganizationDetail;
  viewerId: string;
  orgTraining: LearnerOrganizationTraining | null;
}) {
  const router = useRouter();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const company = detail.type === "COMPANY";
  const groupName = company ? "team" : "class";
  const groupPlural = company ? "teams" : "classes";
  const baseHref = organizationHref(detail.id);
  const enrolledClasses = orgTraining?.classes ?? [];
  const directCourses = orgTraining?.directCourses ?? [];
  const classDetailById = new Map(detail.classes.map((cls) => [cls.id, cls]));
  const courseStats = uniqueCourseStats(orgTraining);
  const percent = Math.max(0, Math.min(100, orgTraining?.completionPercent ?? 0));
  const pill = statusPill(orgTraining?.overdueCount ?? 0, orgTraining?.dueSoonCount ?? 0, percent);
  const PillIcon = pill.icon;

  const enrolledClassIds = new Set(enrolledClasses.map((cls) => cls.id));
  const enrolledTeacherIds = new Set(
    detail.classes.filter((cls) => enrolledClassIds.has(cls.id)).map((cls) => cls.teacher.id),
  );
  // Only show instructors leading classes this student is actually enrolled in.
  const myInstructors = detail.members.filter((m) => enrolledTeacherIds.has(m.userId));

  async function handleLeave() {
    setLeaving(true);
    setLeaveError(null);
    try {
      await apiFetch(`/api/v1/organizations/${encodeURIComponent(detail.id)}/members/${encodeURIComponent(viewerId)}`, {
        method: "DELETE",
      });
      router.push("/my-classes");
      router.refresh();
    } catch (error) {
      setLeaveError(organizationErrorText(error));
      setLeaving(false);
    }
  }

  return (
    <section aria-label="Student overview" className="space-y-6">
      {/* Hero Banner */}
      <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#2434E0]">
              {company ? "Employee training portal" : "Student portal"}
            </p>
            <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium", pill.className)}>
              <PillIcon className="size-3" aria-hidden />
              <span>{pill.label}</span>
            </span>
          </div>
          <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            {enrolledClasses.length > 0
              ? `Enrolled in ${countLabel(enrolledClasses.length, groupName, groupPlural)}`
              : courseStats.total > 0
                ? `${countLabel(courseStats.total, "assigned course", "assigned courses")} ready`
                : `Welcome to ${detail.name}`}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {orgTraining?.nextDueAt ? (
              <>
                Next deadline{orgTraining.nextDueTitle ? ` (${orgTraining.nextDueTitle})` : ""}:{" "}
                <strong className="font-medium text-foreground">
                  <LocalDate iso={orgTraining.nextDueAt} />
                </strong>
              </>
            ) : enrolledClasses.length > 0 ? (
              "Your courses, deadlines, and instructor guidance in one place."
            ) : (
              "Join a class from your instructor or browse available classes to begin."
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {orgTraining?.resumeHref ? (
            <Link
              href={orgTraining.resumeHref}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#2434E0] px-4 text-sm font-medium text-white transition-colors hover:bg-[#2434E0]/90"
            >
              <span>{company ? "Resume training" : "Continue course"}</span>
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          ) : (
            <Link
              href={`${baseHref}?tab=classes`}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#2434E0] px-4 text-sm font-medium text-white transition-colors hover:bg-[#2434E0]/90"
            >
              <GraduationCap className="size-4" aria-hidden />
              <span>Browse {groupPlural}</span>
            </Link>
          )}
          <Link href={`${baseHref}?tab=classes`} className={buttonVariants({ variant: "outline", size: "sm", className: "h-9" })}>
            <GraduationCap className="size-4 text-[#2434E0]" aria-hidden />
            <span>View {groupPlural}</span>
          </Link>
          <Link href="/my-questions" className={buttonVariants({ variant: "outline", size: "sm", className: "h-9" })}>
            <MessageCircleQuestion className="size-4 text-[#2434E0]" aria-hidden />
            <span>Messages</span>
          </Link>
        </div>
      </div>

      {/* Personal Student Metrics */}
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border xl:grid-cols-4">
        <div className="flex flex-col justify-between gap-2 bg-card p-4">
          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Your {groupPlural}
          </dt>
          <div>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {enrolledClasses.length}
            </dd>
            <p className="mt-1 text-xs text-muted-foreground">
              Active in your schedule
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-2 bg-card p-4">
          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Assigned courses
          </dt>
          <div>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {courseStats.total}
            </dd>
            <p className="mt-1 text-xs text-muted-foreground">
              {courseStats.completed} completed
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-2 bg-card p-4">
          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Course completion
          </dt>
          <div>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{percent}%</dd>
            <p className="mt-1 text-xs text-muted-foreground">{pill.label}</p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-2 bg-card p-4">
          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Next deadline
          </dt>
          <div>
            <dd className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {orgTraining?.nextDueAt ? <LocalDate iso={orgTraining.nextDueAt} /> : "None due"}
            </dd>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {orgTraining?.nextDueTitle ?? "No upcoming module deadlines"}
            </p>
          </div>
        </div>
      </dl>

      {/* Enrolled Classes */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Your enrolled {groupPlural}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {enrolledClasses.length > 0
                ? "Pick up directly where you left off or check module deadlines."
                : `You are not enrolled in a ${groupName} yet.`}
            </p>
          </div>
          <Link href={`${baseHref}?tab=classes`} className="text-sm font-medium text-[#2434E0] hover:underline">
            View all {groupPlural}
          </Link>
        </div>

        {enrolledClasses.length > 0 ? (
          <ul className="grid gap-4 lg:grid-cols-2">
            {enrolledClasses.map((cls) => {
              const meta = classDetailById.get(cls.id);
              const coverUrl =
                cls.courses.find((c) => Boolean(c.coverUrl))?.coverUrl ??
                meta?.courses.find((c) => Boolean(c.coverUrl))?.coverUrl ??
                null;
              const clsStatus = statusPill(
                cls.overdueCount,
                cls.dueSoonCount,
                cls.courses.length > 0 && cls.courses.every((c) => c.completed || c.percentComplete >= 100) ? 100 : 0,
              );
              const ClsStatusIcon = clsStatus.icon;
              const primaryCourse = cls.courses[0];

              return (
                <li
                  key={cls.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card"
                >
                  {coverUrl ? (
                    <div className="relative h-32 w-full border-b border-border/60 bg-muted">
                      <img src={coverUrl} alt={cls.name} className="h-full w-full object-cover" />
                      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-black/60 px-4 py-3">
                        <p className="line-clamp-1 text-base font-semibold text-white">{cls.name}</p>
                        <Badge className="shrink-0 bg-[#2434E0] text-white">Enrolled</Badge>
                      </div>
                    </div>
                  ) : (
                    <div className={cn("flex h-32 w-full items-end justify-between gap-2 border-b px-4 py-3.5 text-white", shadeFor(cls.name))}>
                      <span className="line-clamp-2 text-base font-semibold">{cls.name}</span>
                      <Badge className="shrink-0 border border-white/25 bg-white/15 text-white">Enrolled</Badge>
                    </div>
                  )}

                  <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar className="size-8 shrink-0 border border-border">
                          {cls.teacherImage ? <AvatarImage src={cls.teacherImage} alt={cls.teacherName ?? "Instructor"} /> : null}
                          <AvatarFallback className="bg-[#2434E0]/10 text-xs font-semibold text-[#2434E0]">
                            {initialsFor(cls.teacherName ?? "Instructor")}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {cls.teacherName ?? "Instructor"}
                          </p>
                          {cls.startsAt || cls.endsAt ? (
                            <p className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Calendar className="size-3 shrink-0" aria-hidden />
                              <span>
                                <DateRange startsAt={cls.startsAt} endsAt={cls.endsAt} />
                              </span>
                            </p>
                          ) : (
                            <p className="text-xs text-muted-foreground">Instructor</p>
                          )}
                        </div>
                      </div>
                      <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium", clsStatus.className)}>
                        <ClsStatusIcon className="size-3" aria-hidden />
                        <span>{clsStatus.label}</span>
                      </span>
                    </div>

                    <div className="space-y-3">
                      {cls.courses.map((course) => {
                        const coursePct = Math.max(0, Math.min(100, course.percentComplete));
                        return (
                          <div key={course.id} className="flex items-center gap-3 rounded-xl border border-border/80 bg-muted/20 p-3">
                            <CourseCover
                              coverUrl={course.coverUrl}
                              title={course.title}
                              aspect="thumb"
                              className="h-14 w-20 shrink-0 rounded-lg border border-border/60"
                            />
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <Link href={course.resumeHref} className="truncate text-sm font-semibold text-foreground hover:text-[#2434E0] hover:underline">
                                  {course.title}
                                </Link>
                                <span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">
                                  {coursePct}%
                                </span>
                              </div>
                              <div
                                className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                                role="progressbar"
                                aria-label={`${course.title} completion`}
                                aria-valuenow={coursePct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                              >
                                <div className="h-full rounded-full bg-[#2434E0]" style={{ width: `${coursePct}%` }} />
                              </div>
                              {course.nextDueAt ? (
                                <p className="truncate text-xs text-muted-foreground">
                                  Next: {course.nextDueTitle} · Due <LocalDate iso={course.nextDueAt} />
                                </p>
                              ) : (
                                <p className="text-xs text-muted-foreground">
                                  {course.completed ? "Course complete" : `${course.dueDates.length} milestone${course.dueDates.length === 1 ? "" : "s"}`}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                      {primaryCourse ? (
                        <Link
                          href={primaryCourse.resumeHref}
                          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#2434E0] px-3 text-sm font-medium text-white transition-colors hover:bg-[#2434E0]/90"
                        >
                          <span>Continue course</span>
                          <ArrowRight className="size-3.5" aria-hidden />
                        </Link>
                      ) : null}
                      <Link
                        href={`${baseHref}?tab=classes`}
                        className={buttonVariants({ variant: "outline", size: "sm", className: "h-9" })}
                      >
                        Class details
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
            <GraduationCap className="mx-auto size-8 text-muted-foreground" aria-hidden />
            <h3 className="mt-3 text-sm font-semibold text-foreground">No enrolled {groupPlural} yet</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Ask your instructor for a class join link, or review open cohorts in Classes.
            </p>
            <Link href={`${baseHref}?tab=classes`} className={buttonVariants({ size: "sm", className: "mt-4" })}>
              View {groupPlural}
            </Link>
          </div>
        )}
      </section>

      {/* Direct Assigned Courses (if any) */}
      {directCourses.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold tracking-tight text-foreground">Direct assigned courses</h2>
            <Link href="/my-classes" className="text-sm font-medium text-[#2434E0] hover:underline">
              Open in My classes
            </Link>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {directCourses.map((course) => {
              const pct = Math.max(0, Math.min(100, course.percentComplete));
              return (
                <li key={course.id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
                  <CourseCover coverUrl={course.coverUrl} title={course.title} aspect="thumb" className="h-14 w-20 shrink-0 rounded-lg border border-border/60" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="truncate text-sm font-semibold text-foreground">{course.title}</p>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-[#2434E0]" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-xs font-medium tabular-nums text-muted-foreground">{pct}%</span>
                    </div>
                  </div>
                  <Link href={course.resumeHref} className={buttonVariants({ size: "sm" })}>
                    {course.completed ? "Open" : "Resume"}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Instructors & Membership Footer */}
      <div className="grid gap-4 border-t border-border pt-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            {company ? "Your coordinators" : "Your instructors"}
          </h3>
          {myInstructors.length > 0 ? (
            <ul className="flex flex-wrap gap-2.5">
              {myInstructors.map((person) => (
                <li
                  key={person.userId}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2"
                >
                  <Avatar className="size-6 border border-border">
                    {person.image ? <AvatarImage src={person.image} alt={person.name} /> : null}
                    <AvatarFallback className="bg-[#2434E0]/10 text-[10px] font-semibold text-[#2434E0]">
                      {initialsFor(person.name)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="text-sm font-medium text-foreground">{person.name}</span>
                  <Badge variant="outline" className="text-[11px]">
                    {organizationRoleLabel(person.role, detail.type)}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No class instructor assigned yet.</p>
          )}
        </div>

        <div className="flex flex-col items-start gap-2 rounded-xl border border-border bg-card p-4 lg:items-end">
          {leaveError ? (
            <p role="alert" className="text-xs text-destructive">
              {leaveError}
            </p>
          ) : null}
          {confirmLeave ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Leave {detail.name}?</span>
              <Button type="button" size="sm" variant="destructive" disabled={leaving} onClick={handleLeave}>
                {leaving ? "Leaving..." : "Confirm leave"}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={leaving} onClick={() => setConfirmLeave(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1.5 text-muted-foreground hover:text-destructive"
              onClick={() => setConfirmLeave(true)}
            >
              <LogOut className="size-3.5" aria-hidden />
              <span>Leave organisation</span>
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
