import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ClassCourseOptionsView, ClassGradebookView, TeachClassDetail } from "@/shared/api/classes";
import type { MyOrganizationsView, OrganizationDetail } from "@/shared/api/organizations";
import { requireVerifiedUser } from "@/server/auth/guards";
import { signOutAction } from "@/server/auth/actions";
import { ApiError } from "@/lib/api-client";
import { serverApiFetch } from "@/lib/api-server";
import { organizationHref } from "@/lib/organizations";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { OrganizationShell } from "@/components/organizations/organization-shell";
import { ClassTabs } from "@/components/classes/class-tabs";
import { CopyJoinLinkButton } from "@/components/classes/copy-join-link-button";
import { DateRange } from "@/components/classes/local-date";
import { DueDatesPanel } from "@/components/classes/due-dates-panel";
import { GradebookTable } from "@/components/classes/gradebook-table";
import { RosterPanel } from "@/components/classes/roster-panel";
import { SettingsPanel } from "@/components/classes/settings-panel";

export const metadata: Metadata = { title: "Class" };

const CLASS_SHADES = [
  "bg-[#2434E0]",
  "bg-[#1E293B]",
  "bg-[#312E81]",
  "bg-[#0F766E]",
] as const;

function classShade(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return CLASS_SHADES[Math.abs(hash) % CLASS_SHADES.length]!;
}

export default async function OrganizationClassPage({
  params,
}: {
  params: Promise<{ organizationId: string; classId: string }>;
}) {
  const { organizationId, classId } = await params;
  const user = await requireVerifiedUser();
  const back = `${organizationHref(organizationId)}?tab=classes`;
  const id = encodeURIComponent(classId);

  let loaded: [
    TeachClassDetail,
    ClassGradebookView,
    ClassCourseOptionsView,
    OrganizationDetail,
    MyOrganizationsView,
  ];
  try {
    loaded = await Promise.all([
      serverApiFetch<TeachClassDetail>(`/api/v1/teach/classes/${id}`),
      serverApiFetch<ClassGradebookView>(`/api/v1/teach/classes/${id}/gradebook`),
      serverApiFetch<ClassCourseOptionsView>(`/api/v1/teach/classes/course-options?organizationId=${encodeURIComponent(organizationId)}`),
      serverApiFetch<OrganizationDetail>(`/api/v1/organizations/${encodeURIComponent(organizationId)}`),
      serverApiFetch<MyOrganizationsView>("/api/v1/organizations"),
    ]);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return (
        <div className="mx-auto w-full max-w-xl px-4 py-16 text-center sm:px-6">
          <h1 className="text-2xl font-semibold tracking-tight">You cannot open this class</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Only the teacher of a class and the organization admins can open it.
          </p>
          <Link href={back} className={buttonVariants({ className: "mt-6" })}>
            Back to classes
          </Link>
        </div>
      );
    }
    throw error;
  }

  const [detail, gradebook, { courses: options }, orgDetail, { organizations }] = loaded;
  // The class in the URL must belong to the organization in the URL.
  if (detail.organization?.id !== organizationId) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16 text-center sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">You cannot open this class</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          This class does not belong to this organization.
        </p>
        <Link href={back} className={buttonVariants({ className: "mt-6" })}>
          Back to classes
        </Link>
      </div>
    );
  }
  const groupNoun = orgDetail.type === "COMPANY" ? "team" : "class";
  const groupPlural = orgDetail.type === "COMPANY" ? "teams" : "classes";
  const memberNoun = orgDetail.type === "COMPANY" ? "employee" : "student";
  const memberPlural = orgDetail.type === "COMPANY" ? "employees" : "students";
  const isAdmin = orgDetail.viewerRole === "ADMIN";
  const isMentor = orgDetail.viewerRole === "MENTOR";

  const sidebarSections = [
    { key: "overview", label: "Overview" },
    ...(isAdmin || isMentor ? [{ key: "monitoring", label: "Monitoring" }] : []),
    ...(isAdmin ? [{ key: "analytics", label: "Analytics" }] : []),
    { key: "classes", label: "Classes" },
    ...(isAdmin || isMentor ? [{ key: "reviews", label: "Reviews" }, { key: "questions", label: "Questions" }] : []),
    { key: "people", label: "People" },
    ...(isAdmin || isMentor ? [{ key: "courses", label: "Courses" }, { key: "reports", label: "Reports" }] : []),
    ...(isAdmin
      ? [
          { key: "enrollments", label: "Enrollments" },
          ...(orgDetail.type === "EDUCATION"
            ? [{ key: "instructors", label: "Instructors" }, { key: "campaigns", label: "Discounts" }]
            : [{ key: "compliance", label: "Compliance" }]),
          { key: "billing", label: "Billing" },
          { key: "audit", label: "Audit log" },
          { key: "invites", label: "Invites" },
          { key: "settings", label: "Settings" },
        ]
      : []),
  ];

  // Compute class KPIs from live member/gradebook data
  const memberProgresses = detail.members.flatMap((m) =>
    m.courses.filter((c) => c.state === "active" || c.state === "completed").map((c) => c.percentComplete),
  );
  const avgProgress =
    memberProgresses.length > 0
      ? Math.round(memberProgresses.reduce((sum, v) => sum + v, 0) / memberProgresses.length)
      : 0;
  const totalLate = gradebook.rows.reduce((sum, row) => sum + row.lateCount, 0);

  return (
    <OrganizationShell
      user={user}
      signOutAction={signOutAction}
      organizations={organizations}
      organization={{ id: orgDetail.id, type: orgDetail.type }}
      sections={sidebarSections}
      activeKey="classes"
    >
      <div className="space-y-6">
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)]">
          <div className={`px-6 py-6 text-white ${classShade(detail.name)}`}>
            <Link
              href={back}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-white/80 hover:text-white"
            >
              <ArrowLeft className="size-3.5" aria-hidden /> Back to {orgDetail.name} {groupPlural}
            </Link>

            <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                    {detail.name}
                  </h1>
                  {detail.archived ? (
                    <Badge variant="outline" className="border-white/40 text-white">
                      Archived
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-1.5 text-sm text-white/85">
                  {detail.courses.length > 0
                    ? detail.courses.map((c) => c.title).join(", ")
                    : "No courses assigned yet"}
                  {detail.startsAt || detail.endsAt ? " · " : ""}
                  <DateRange startsAt={detail.startsAt} endsAt={detail.endsAt} />
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/20 bg-black/20 px-3 py-2">
                <span className="text-xs text-white/80">Join code</span>
                <span className="font-mono text-sm font-semibold tracking-wide text-white">
                  {detail.joinCode}
                </span>
                <CopyJoinLinkButton
                  joinUrl={detail.joinUrl}
                  size="xs"
                  variant="secondary"
                  className="bg-white text-[#2434E0] hover:bg-white/90"
                />
              </div>
            </div>
          </div>

          <dl className="grid grid-cols-2 divide-y divide-border/70 border-t border-border sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="p-4">
              <dt className="text-xs font-medium text-muted-foreground">
                {orgDetail.type === "COMPANY" ? "Employees" : "Students"}
              </dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                {detail.memberCount}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {detail.memberCount === 1 ? memberNoun : memberPlural}
                </span>
              </dd>
            </div>

            <div className="p-4">
              <dt className="text-xs font-medium text-muted-foreground">Avg progress</dt>
              <dd className="mt-1 flex items-center gap-2.5">
                <span className="text-xl font-semibold tabular-nums text-foreground">{avgProgress}%</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full rounded-full bg-[#2434E0]" style={{ width: `${avgProgress}%` }} />
                </div>
              </dd>
            </div>

            <div className="p-4">
              <dt className="text-xs font-medium text-muted-foreground">Courses</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                {detail.courses.length}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">assigned</span>
              </dd>
            </div>

            <div className="p-4">
              <dt className="text-xs font-medium text-muted-foreground">Late deadlines</dt>
              <dd
                className={`mt-1 text-xl font-semibold tabular-nums ${
                  totalLate > 0 ? "text-destructive" : "text-foreground"
                }`}
              >
                {totalLate}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {totalLate === 0 ? "on track" : "overdue"}
                </span>
              </dd>
            </div>
          </dl>
        </div>

        <ClassTabs
          label={`${groupNoun} sections`}
          panels={[
            { key: "gradebook", label: "Gradebook", node: <GradebookTable classId={detail.id} gradebook={gradebook} organizationId={orgDetail.id} /> },
            {
              key: "learners",
              label: orgDetail.type === "COMPANY" ? "Employees" : "Students",
              node: <RosterPanel detail={detail} organizationId={orgDetail.id} />,
            },
            { key: "due-dates", label: "Due dates", node: <DueDatesPanel detail={detail} /> },
            { key: "settings", label: "Settings", node: <SettingsPanel detail={detail} options={options} /> },
          ]}
        />
      </div>
    </OrganizationShell>
  );
}
