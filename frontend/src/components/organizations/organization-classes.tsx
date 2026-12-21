import Link from "next/link";
import { ArrowRight, GraduationCap } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { LocalDate } from "@/components/classes/local-date";
import { NewClassForm } from "@/components/classes/new-class-form";
import { countLabel, organizationClassHref } from "@/lib/organizations";
import type { ClassCourseRef } from "@/shared/api/classes";
import type { LearnerOrganizationTraining, OrgTrainingClass } from "@/shared/api/learner-org-training";
import type { OrganizationDetail } from "@/shared/api/organizations";

const SHADE_PALETTE = [
  "bg-[#2434E0] border-[#3B4BF2]",
  "bg-[#1E293B] border-[#334155]",
  "bg-[#312E81] border-[#4338CA]",
  "bg-[#0F766E] border-[#14B8A6]/40",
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

export function OrganizationClasses({
  detail,
  options,
  orgTraining = null,
}: {
  detail: OrganizationDetail;
  options: ClassCourseRef[];
  orgTraining?: LearnerOrganizationTraining | null;
}) {
  const groupLabel = detail.type === "COMPANY" ? "team" : "class";
  const groupPlural = detail.type === "COMPANY" ? "teams" : "classes";
  const peopleLabel = detail.type === "COMPANY" ? "employee" : "learner";
  const canCreate = ["ADMIN", "MENTOR"].includes(detail.viewerRole);
  const isLearner = detail.viewerRole === "LEARNER";
  const enrolledByClassId = new Map((orgTraining?.classes ?? []).map((cls) => [cls.id, cls]));
  const active = detail.classes.filter((item) => !item.archived);
  const archived = detail.classes.filter((item) => item.archived);
  const enrolledActive = isLearner ? active.filter((item) => enrolledByClassId.has(item.id)) : [];

  return (
    <section aria-label="Organization classes" className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            {groupLabel === "team" ? "Teams" : "Classes"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {isLearner
              ? groupLabel === "team"
                ? `Your assigned teams and training programs at ${detail.name}.`
                : `Your enrolled classes and active cohorts at ${detail.name}.`
              : groupLabel === "team"
                ? "Group employees by department or cohort, then assign training courses."
                : "Organize students into class groups, choose their courses, and manage access."}
          </p>
        </div>
        {canCreate ? (
          <NewClassForm options={options} startOpen={detail.classes.length === 0} organizationId={detail.id} groupLabel={groupLabel} />
        ) : null}
      </header>
      {detail.classes.length ? (
        isLearner ? (
          enrolledActive.length > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold">Your enrolled {groupPlural}</h3>
                <Badge variant="secondary">{enrolledActive.length}</Badge>
              </div>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {enrolledActive.map((item) => (
                  <ClassCard
                    key={item.id}
                    item={item}
                    organizationId={detail.id}
                    groupLabel={groupLabel}
                    peopleLabel={peopleLabel}
                    enrolledClass={enrolledByClassId.get(item.id) ?? null}
                    learnerView
                  />
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
              <GraduationCap className="mx-auto size-8 text-muted-foreground" aria-hidden />
              <h3 className="mt-3 font-semibold">You are not enrolled in a {groupLabel} yet</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Open a class invite link from your instructor to join your cohort.
              </p>
            </div>
          )
        ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold">Active {groupPlural}</h3>
            <Badge variant="secondary">{active.length}</Badge>
          </div>
          {active.length ? (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {active.map((item) => (
                <ClassCard key={item.id} item={item} organizationId={detail.id} groupLabel={groupLabel} peopleLabel={peopleLabel} />
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">
              No active {groupPlural}. Create one above or restore an archived {groupLabel}.
            </p>
          )}
          {archived.length ? (
            <details className="rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)]">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
                Archived {groupPlural} ({archived.length})
              </summary>
              <ul className="divide-y border-t">
                {archived.map((item) => (
                  <ClassCard key={item.id} item={item} organizationId={detail.id} groupLabel={groupLabel} peopleLabel={peopleLabel} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
        )
      ) : (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <GraduationCap className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <h3 className="mt-3 font-semibold">No {groupPlural} yet</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {isLearner ? `No ${groupPlural} have been opened in this organization yet.` : `Create your first ${groupLabel} to add people and courses.`}
          </p>
        </div>
      )}
    </section>
  );
}

function ClassCard({
  item,
  organizationId,
  groupLabel,
  peopleLabel,
  enrolledClass = null,
  learnerView = false,
}: {
  item: OrganizationDetail["classes"][number];
  organizationId: string;
  groupLabel: string;
  peopleLabel: string;
  enrolledClass?: OrgTrainingClass | null;
  learnerView?: boolean;
}) {
  const coverUrl = item.courses.find((course) => Boolean(course.coverUrl))?.coverUrl ?? null;
  const primaryCourse = enrolledClass?.courses[0] ?? null;
  const coursePct = primaryCourse ? Math.max(0, Math.min(100, primaryCourse.percentComplete)) : null;

  return (
    <li className="flex flex-col overflow-hidden rounded-xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)]">
      {coverUrl ? (
        <div className="relative h-40 w-full border-b border-border/60 bg-muted">
          <img src={coverUrl} alt={item.name} className="h-full w-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 bg-black/55 px-4 py-3.5">
            <p className="line-clamp-2 pr-14 text-base font-semibold text-white">{item.name}</p>
          </div>
        </div>
      ) : (
        <div
          aria-hidden
          className={`flex h-40 w-full items-end border-b px-4 py-4 text-left text-base font-semibold text-white ${shadeFor(item.name)}`}
        >
          <span className="line-clamp-2 pr-14">{item.name}</span>
        </div>
      )}

      <div className="relative flex flex-1 flex-col p-5 pt-7">
        <Avatar className="absolute -top-7 right-4 size-13 ring-2 ring-card">
          {item.teacher.image ? <AvatarImage src={item.teacher.image} alt={item.teacher.name} /> : null}
          <AvatarFallback className="bg-[#2434E0] text-sm font-semibold text-white">
            {initialsFor(item.teacher.name)}
          </AvatarFallback>
        </Avatar>

        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">{item.teacher.name}</h3>
          <div className="flex shrink-0 items-center gap-1.5">
            {enrolledClass ? <Badge className="bg-[#2434E0] text-white">Enrolled</Badge> : null}
            {item.archived ? <Badge variant="outline">Archived</Badge> : null}
          </div>
        </div>

        <p className="mt-1 truncate text-xs text-muted-foreground">
          {learnerView
            ? `${item.courses.length} ${item.courses.length === 1 ? "course" : "courses"}`
            : countLabel(item.memberCount, peopleLabel, `${peopleLabel}s`)}
        </p>

        <p className="mt-3 truncate text-xs text-muted-foreground">
          {item.courses.length ? item.courses.map((course) => course.title).join(", ") : "No courses assigned"}
        </p>

        {enrolledClass && coursePct !== null ? (
          <div className="mt-3 space-y-1.5 rounded-lg border border-border/60 bg-muted/20 p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">Your progress</span>
              <span className="font-semibold tabular-nums text-foreground">{coursePct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-[#2434E0]" style={{ width: `${coursePct}%` }} />
            </div>
            {enrolledClass.nextDueAt ? (
              <p className="text-[11px] text-muted-foreground">
                Next due: <LocalDate iso={enrolledClass.nextDueAt} />
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-auto pt-4">
          <div className="border-t border-border/60 pt-3">
            {item.canOpen ? (
              <Link
                href={organizationClassHref(organizationId, item.id)}
                className={buttonVariants({ size: "sm", variant: "secondary", className: "w-full justify-center" })}
              >
                Open {groupLabel}
              </Link>
            ) : enrolledClass && primaryCourse ? (
              <Link
                href={primaryCourse.resumeHref}
                className={buttonVariants({ size: "sm", className: "w-full justify-center gap-1.5 bg-[#2434E0] text-white hover:bg-[#2434E0]/90" })}
              >
                <span>Continue course</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden />
              </Link>
            ) : (
              <span className="text-xs text-muted-foreground">
                {learnerView ? "Ask your instructor for a join link" : `Run by ${item.teacher.name}`}
              </span>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
