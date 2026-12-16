import type { Metadata } from "next";
import Link from "next/link";
import { Building2, GraduationCap } from "lucide-react";
import { Dot } from "@/components/brand/dot";
import { MyClassCard } from "@/components/classes/my-class-card";
import { MyClassesOrgBanner } from "@/components/classes/my-classes-org-banner";
import { buttonVariants } from "@/components/ui/button";
import { organizationHref } from "@/lib/organizations";
import type { MyClassesView } from "@/shared/api/classes";
import type { LearnerOrgTrainingView } from "@/shared/api/learner-org-training";
import { requireLearnSurface } from "@/server/auth/guards";
import { serverApiFetch } from "@/lib/api-server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "My classes" };

export default async function MyClassesPage() {
  const user = await requireLearnSurface();
  const [{ classes }, orgTraining] = await Promise.all([
    serverApiFetch<MyClassesView>("/api/v1/classes"),
    serverApiFetch<LearnerOrgTrainingView>("/api/v1/learner/org-training").catch(() => null),
  ]);

  const directOrgCourses = (orgTraining?.organizations ?? []).filter((org) => org.directCourses.length > 0);
  const totalItems = classes.length + directOrgCourses.length;

  const hasCompany =
    classes.some((item) => item.organization?.type === "COMPANY") ||
    directOrgCourses.some((org) => org.type === "COMPANY");
  const allCompany =
    totalItems > 0 &&
    classes.every((item) => item.organization?.type === "COMPANY") &&
    directOrgCourses.every((org) => org.type === "COMPANY");

  const heading = allCompany
    ? "My training"
    : hasCompany
      ? "My classes and training"
      : "My classes";

  const subtitle = allCompany
    ? "Assigned company training, your progress, and upcoming or overdue deadlines."
    : hasCompany
      ? "Your assigned training and classes, with each course, your progress and what is due next."
      : "The classes you have joined, with each course, your progress and what is due next.";

  const orgList = orgTraining?.organizations ?? [];
  const showCreateOrgPrompt = !allCompany && classes.length === 0 && orgList.length === 0;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[32px] leading-tight tracking-[-0.035em] sm:text-[40px]">{heading}</h1>
          <p className="mt-2 max-w-2xl text-base text-muted-foreground sm:text-lg">{subtitle}</p>
        </div>
        {orgList.length === 1 ? (
          <Link
            href={organizationHref(orgList[0]!.id)}
            className={buttonVariants({ variant: "outline", size: "sm", className: "shrink-0 gap-2 self-start sm:self-auto" })}
          >
            {orgList[0]!.type === "COMPANY" ? (
              <Building2 className="size-4 text-[#2434E0]" aria-hidden />
            ) : (
              <GraduationCap className="size-4 text-[#2434E0]" aria-hidden />
            )}
            <span>Open {orgList[0]!.name}</span>
          </Link>
        ) : orgList.length > 1 ? (
          <Link
            href="/organizations"
            className={buttonVariants({ variant: "outline", size: "sm", className: "shrink-0 gap-2 self-start sm:self-auto" })}
          >
            <Building2 className="size-4 text-[#2434E0]" aria-hidden />
            <span>Your organisations</span>
          </Link>
        ) : null}
      </header>

      {showCreateOrgPrompt ? (
        <p className="mt-4 text-base text-muted-foreground">
          Teach a class?{" "}
          <Link href="/organizations" className="font-bold text-primary underline-offset-4 hover:underline">
            Create an organisation.
          </Link>
        </p>
      ) : null}

      {totalItems > 0 ? (
        <div className="mt-8 space-y-8">
          <MyClassesOrgBanner organizations={orgList} viewerId={user.id} />
          {classes.length > 0 ? (
            <section aria-label={allCompany ? "Assigned cohorts" : "Classes"} className="space-y-4">
              {directOrgCourses.length > 0 ? (
                <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {allCompany ? "Training cohorts" : "Classes"}
                </h2>
              ) : null}
              <ul className="space-y-5">
                {classes.map((item) => (
                  <MyClassCard key={item.id} item={item} />
                ))}
              </ul>
            </section>
          ) : null}

          {directOrgCourses.length > 0 ? (
            <section
              aria-label="Direct organization assignments"
              className={cn("space-y-4", classes.length > 0 && "border-t border-border pt-8")}
            >
              {classes.length > 0 ? (
                <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {allCompany ? "Direct training" : "Organization assignments"}
                </h2>
              ) : null}
              {directOrgCourses.map((org) => {
                const isCompany = org.type === "COMPANY";
                return (
                  <div key={org.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                    <div className="border-b border-border/80 bg-muted/20 px-5 py-4">
                      <h2 className="text-lg font-semibold tracking-[-0.02em] text-foreground">
                        {isCompany ? "Assigned training" : "Assigned courses"}
                      </h2>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Assigned by{" "}
                        <Link href={organizationHref(org.id)} className="font-medium text-[#2434E0] hover:underline">
                          {org.name}
                        </Link>
                      </p>
                    </div>
                    <ul className="divide-y divide-border/70 p-5">
                      {org.directCourses.map((course) => {
                        const percent = Math.max(0, Math.min(100, course.percentComplete));
                        return (
                          <li
                            key={course.id}
                            className="space-y-3 py-4 first:pt-0 last:pb-0"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="min-w-0 text-base font-semibold text-foreground">
                                {course.title}
                              </h3>
                              <span className="text-xs font-medium text-muted-foreground">
                                {course.completed
                                  ? "Completed"
                                  : percent > 0
                                    ? "In progress"
                                    : "Assigned"}
                              </span>
                            </div>

                            <div className="flex items-center gap-3">
                              <div
                                className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                                role="progressbar"
                                aria-label={`${course.title} progress`}
                                aria-valuenow={percent}
                                aria-valuemin={0}
                                aria-valuemax={100}
                              >
                                <div
                                  className="h-full rounded-full bg-[#2434E0] transition-[width] duration-200"
                                  style={{ width: `${percent}%` }}
                                />
                              </div>
                              <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
                                {percent}%
                              </span>
                            </div>

                            <div>
                              <Link
                                href={course.resumeHref}
                                className={cn(
                                  "inline-flex h-8 items-center justify-center rounded-md px-3 text-xs font-medium transition-colors",
                                  course.completed
                                    ? "border border-border bg-background text-foreground hover:bg-muted"
                                    : "border border-[#2434E0] bg-[#2434E0] text-white hover:bg-[#2434E0]/90"
                                )}
                              >
                                {course.completed
                                  ? isCompany
                                    ? "Open training"
                                    : "Open course"
                                  : isCompany
                                    ? "Continue training"
                                    : "Continue course"}
                              </Link>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </section>
          ) : null}
        </div>
      ) : (
        <div className="mt-8 flex flex-col items-center border border-border bg-card px-6 py-14 text-center">
          <Dot mood="sleep" size={112} />
          <h2 className="mt-4 text-xl tracking-[-0.02em]">You are not in a class yet</h2>
          <p className="mt-2 max-w-sm text-base text-muted-foreground">
            If your teacher sent you a join link, open it to join their class.
          </p>
          <Link
            href="/my-courses"
            className="mt-6 inline-flex h-9 items-center justify-center rounded-md border border-primary bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go to my learning
          </Link>
        </div>
      )}
    </div>
  );
}
