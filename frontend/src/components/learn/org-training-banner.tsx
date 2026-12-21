import Link from "next/link";
import { AlertCircle, ArrowRight, Building2, CheckCircle2, Clock, GraduationCap } from "lucide-react";
import { LocalDate } from "@/components/classes/local-date";
import { buttonVariants } from "@/components/ui/button";
import { organizationHref } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import type { LearnerOrganizationTraining, LearnerOrgTrainingView } from "@/shared/api/learner-org-training";

function uniqueAssignedCourseCount(org: LearnerOrganizationTraining): number {
  const ids = new Set<string>();
  for (const cls of org.classes) {
    for (const course of cls.courses) ids.add(course.id);
  }
  for (const course of org.directCourses) ids.add(course.id);
  return ids.size;
}

function getOrgStatus(org: LearnerOrganizationTraining): {
  label: string;
  className: string;
  icon: typeof CheckCircle2;
} {
  if (org.overdueCount > 0) {
    return {
      label: `${org.overdueCount} overdue`,
      className: "border-destructive/30 bg-destructive/10 text-destructive",
      icon: AlertCircle,
    };
  }
  if (org.dueSoonCount > 0) {
    return {
      label: `${org.dueSoonCount} due soon`,
      className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
      icon: Clock,
    };
  }
  if (org.completionPercent >= 100) {
    return {
      label: "Complete",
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

export function OrgTrainingBanner({
  orgTraining,
}: {
  orgTraining: LearnerOrgTrainingView | null | undefined;
}) {
  if (!orgTraining) return null;

  const activeOrgs = orgTraining.organizations.filter(
    (org) => org.classes.length > 0 || org.directCourses.length > 0
  );
  if (activeOrgs.length === 0) return null;

  return (
    <section
      aria-label="Organization training and classes"
      className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card"
    >
      {activeOrgs.map((org) => {
        const isCompany = org.type === "COMPANY";
        const courseCount = uniqueAssignedCourseCount(org);
        const status = getOrgStatus(org);
        const StatusIcon = status.icon;
        const percent = Math.max(0, Math.min(100, org.completionPercent));
        const primaryClass = org.classes[0];

        return (
          <div key={org.id} className="p-4 sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 flex-1 items-start gap-3.5">
                <Link
                  href={organizationHref(org.id)}
                  aria-label={`Open ${org.name}`}
                  className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#2434E0] text-white transition-opacity hover:opacity-90"
                >
                  {isCompany ? <Building2 className="size-5" /> : <GraduationCap className="size-5" />}
                </Link>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold tracking-tight text-foreground">
                      <Link href={organizationHref(org.id)} className="hover:text-[#2434E0] hover:underline">
                        {org.name}
                      </Link>
                    </h2>
                    {primaryClass ? (
                      <span className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs font-medium text-foreground">
                        {primaryClass.name}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {isCompany ? "Company training" : "Classes"}
                      </span>
                    )}
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
                        status.className
                      )}
                    >
                      <StatusIcon className="size-3" aria-hidden />
                      <span>{status.label}</span>
                    </span>
                  </div>

                  <div className="flex max-w-md items-center gap-3">
                    <div
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-label={`${org.name} completion`}
                      aria-valuenow={percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className="h-full rounded-full bg-[#2434E0] transition-[width] duration-200"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">
                      {percent}%
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {courseCount} {courseCount === 1 ? "course" : "courses"} assigned
                    </span>
                    {org.classes.length > 1 ? (
                      <>
                        <span className="text-muted-foreground/40" aria-hidden>·</span>
                        <span>{org.classes.length} {isCompany ? "teams" : "classes"}</span>
                      </>
                    ) : null}
                    {org.nextDueAt ? (
                      <>
                        <span className="text-muted-foreground/40" aria-hidden>·</span>
                        <span>
                          Next due{org.nextDueTitle ? ` (${org.nextDueTitle})` : ""}:{" "}
                          <LocalDate iso={org.nextDueAt} />
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Link
                  href="/my-classes"
                  className={buttonVariants({ variant: "outline", size: "sm", className: "h-9" })}
                >
                  {isCompany ? "View training" : "View classes"}
                </Link>
                {org.resumeHref ? (
                  <Link
                    href={org.resumeHref}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#2434E0] px-3.5 text-sm font-medium text-white transition-colors hover:bg-[#2434E0]/90"
                  >
                    <span>{isCompany ? "Resume training" : "Resume"}</span>
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
