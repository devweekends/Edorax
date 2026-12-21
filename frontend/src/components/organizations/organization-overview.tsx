import Link from "next/link";
import { ArrowRight, BookOpen, Check, CircleHelp, ClipboardCheck, Gauge, GraduationCap, Users } from "lucide-react";
import type { LearnerOrganizationTraining } from "@/shared/api/learner-org-training";
import type { OrganizationDetail } from "@/shared/api/organizations";
import { countLabel, organizationClassHref, organizationHref } from "@/lib/organizations";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { EducatorOverviewDashboard } from "@/components/organizations/educator-overview-dashboard";
import { CompanyOverviewDashboard } from "@/components/organizations/company-overview-dashboard";
import { StudentOrgOverview } from "@/components/organizations/student-org-overview";

const SHADE_PALETTE = [
  "bg-[#2434E0]",
  "bg-[#1E293B]",
  "bg-[#312E81]",
  "bg-[#0F766E]",
] as const;

function shadeFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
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

export function OrganizationOverview({
  detail,
  viewerId = "",
  orgTraining = null,
}: {
  detail: OrganizationDetail;
  options?: unknown[];
  viewerId?: string;
  orgTraining?: LearnerOrganizationTraining | null;
}) {
  if (detail.viewerRole === "LEARNER") {
    return <StudentOrgOverview detail={detail} viewerId={viewerId} orgTraining={orgTraining} />;
  }
  const { stats } = detail;
  const company = detail.type === "COMPANY";
  const groupName = company ? "team" : "class";
  const groupPlural = company ? "teams" : "classes";
  const peopleName = company ? "employee" : "student";
  const peoplePlural = company ? "employees" : "students";
  const activeClasses = detail.classes.filter((item) => !item.archived);
  const baseHref = organizationHref(detail.id);

  const steps = [
    { label: "Invite your team", description: "Add mentors, teachers, and learners.", complete: detail.members.length > 1, href: "invites", icon: Users },
    { label: "Add an organization course", description: "Create a course or bring in a mentor.", complete: detail.courses.length > 0, href: "courses", icon: BookOpen },
    { label: `Create your first ${groupName}`, description: company ? "Group employees and assign their training." : "Group learners and choose their courses.", complete: activeClasses.length > 0, href: "classes", icon: GraduationCap },
  ];

  const setupChecklist = detail.viewerRole === "ADMIN" && steps.some((step) => !step.complete) ? (
    <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgb(10_15_44/4%)] sm:p-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">Get your organization started</h2>
        <p className="mt-1 text-sm text-muted-foreground">A short setup checklist to get your team learning.</p>
      </div>
      <ol className="mt-4 grid gap-3 lg:grid-cols-3">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <li key={step.label}>
              <Link
                href={`${baseHref}?tab=${step.href}`}
                className="flex h-full items-start gap-3 rounded-xl border border-border p-4 transition-colors hover:bg-muted/40"
              >
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-muted">
                  {step.complete ? (
                    <Check className="size-4 text-emerald-600" aria-hidden />
                  ) : (
                    <Icon className="size-4 text-muted-foreground" aria-hidden />
                  )}
                </span>
                <span>
                  <span className="block text-sm font-semibold">{step.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {step.complete ? "Done" : step.description}
                  </span>
                </span>
                <ArrowRight className="ml-auto mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  ) : null;

  if (detail.type === "EDUCATION" && detail.viewerRole === "ADMIN") {
    return (
      <section aria-label="Overview" className="space-y-6">
        {setupChecklist}
        <EducatorOverviewDashboard detail={detail} />
      </section>
    );
  }
  if (company && detail.viewerRole === "ADMIN") {
    return (
      <section aria-label="Overview" className="space-y-6">
        {setupChecklist}
        <CompanyOverviewDashboard detail={detail} />
      </section>
    );
  }

  const isMentor = detail.viewerRole === "MENTOR";
  const leadingClasses = activeClasses.filter((cls) => cls.canOpen);
  const displayClasses = isMentor && leadingClasses.length > 0 ? leadingClasses : activeClasses;
  const studentsLed = leadingClasses.reduce((sum, cls) => sum + cls.memberCount, 0);

  const numbers = isMentor
    ? [
        { label: `Your ${groupPlural}`, value: leadingClasses.length, note: `${activeClasses.length} total in org` },
        { label: `Your ${peoplePlural}`, value: studentsLed, note: `Enrolled in your ${groupPlural}` },
        { label: "Active this week", value: stats.activeLearners7d, note: `Across ${detail.name}` },
        { label: "Org courses", value: detail.courses.length, note: "Available to assign" },
      ]
    : [
        { label: "Members", value: detail.members.length, note: "Organization directory" },
        { label: company ? "Teams" : "Active classes", value: stats.classes, note: "Running right now" },
        { label: company ? "Employees" : "Students", value: stats.learners, note: "Enrolled learners" },
        { label: "Active this week", value: stats.activeLearners7d, note: "Studied in last 7d" },
      ];

  return (
    <section aria-label="Overview" className="space-y-6">
      {isMentor ? (
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#2434E0]">
              Instructor workspace
            </p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground">
              {leadingClasses.length > 0
                ? `Leading ${countLabel(leadingClasses.length, groupName, groupPlural)} with ${countLabel(studentsLed, peopleName, peoplePlural)}`
                : `Teaching in ${detail.name}`}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Jump into live student monitoring, grade waiting submissions, or open your class gradebook.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href={`${baseHref}?tab=monitoring`}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#2434E0] px-3.5 text-sm font-medium text-white transition-colors hover:bg-[#2434E0]/90"
            >
              <Gauge className="size-4" aria-hidden />
              <span>Student monitoring</span>
            </Link>
            <Link
              href={`${baseHref}?tab=reviews`}
              className={buttonVariants({ variant: "outline", size: "sm", className: "h-9" })}
            >
              <ClipboardCheck className="size-4 text-[#2434E0]" aria-hidden />
              <span>Reviews</span>
            </Link>
            <Link
              href={`${baseHref}?tab=questions`}
              className={buttonVariants({ variant: "outline", size: "sm", className: "h-9" })}
            >
              <CircleHelp className="size-4 text-[#2434E0]" aria-hidden />
              <span>Questions</span>
            </Link>
          </div>
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border xl:grid-cols-4">
        {numbers.map((item) => (
          <div key={item.label} className="flex flex-col justify-between gap-2 bg-card p-4">
            <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{item.label}</dt>
            <div>
              <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{item.value}</dd>
              <p className="mt-1 text-xs text-muted-foreground">{item.note}</p>
            </div>
          </div>
        ))}
      </dl>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {isMentor && leadingClasses.length > 0
                ? `Classes you teach`
                : `Your ${company ? "teams" : "classes"}`}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {countLabel(activeClasses.length, company ? "active team" : "active class", company ? "active teams" : "active classes")} · {countLabel(stats.teachers, company ? "instructor" : "member", company ? "instructors" : "members")}
            </p>
          </div>
          <Link href={`${baseHref}?tab=classes`} className="text-sm font-medium text-[#2434E0] hover:underline">
            View all {company ? "teams" : "classes"}
          </Link>
        </div>

        {displayClasses.length > 0 ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {displayClasses.slice(0, 6).map((item) => {
              const coverUrl = item.courses.find((course) => Boolean(course.coverUrl))?.coverUrl ?? null;
              return (
                <li
                  key={item.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
                >
                  {coverUrl ? (
                    <div className="relative h-32 w-full border-b border-border/60 bg-muted">
                      <img src={coverUrl} alt={item.name} className="h-full w-full object-cover" />
                      <div className="absolute inset-x-0 bottom-0 bg-black/55 px-4 py-3">
                        <p className="line-clamp-1 pr-12 text-sm font-semibold text-white">{item.name}</p>
                      </div>
                    </div>
                  ) : (
                    <div
                      aria-hidden
                      className={`flex h-32 w-full items-end border-b px-4 py-3 text-left text-sm font-semibold text-white ${shadeFor(item.name)}`}
                    >
                      <span className="line-clamp-1 pr-12">{item.name}</span>
                    </div>
                  )}

                  <div className="relative flex flex-1 flex-col p-4 pt-6">
                    <Avatar className="absolute -top-6 right-4 size-11 ring-2 ring-card">
                      {item.teacher.image ? <AvatarImage src={item.teacher.image} alt={item.teacher.name} /> : null}
                      <AvatarFallback className="bg-[#2434E0] text-xs font-semibold text-white">
                        {initialsFor(item.teacher.name)}
                      </AvatarFallback>
                    </Avatar>

                    <p className="text-xs font-medium text-foreground">{item.teacher.name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {countLabel(item.memberCount, peopleName, `${peopleName}s`)}
                    </p>
                    <p className="mt-2 truncate text-xs text-muted-foreground">
                      {item.courses.length ? item.courses.map((course) => course.title).join(", ") : "No courses assigned"}
                    </p>

                    <div className="mt-auto pt-3">
                      {item.canOpen ? (
                        <Link
                          href={organizationClassHref(detail.id, item.id)}
                          className={buttonVariants({ size: "sm", variant: "secondary", className: "w-full justify-center" })}
                        >
                          Open {groupName}
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">Run by {item.teacher.name}</span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">
            No {company ? "teams" : "classes"} assigned yet. Open {company ? "Teams" : "Classes"} to create one.
          </p>
        )}
      </section>
    </section>
  );
}
