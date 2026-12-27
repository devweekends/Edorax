import type { Metadata } from "next";
import { Building2, GraduationCap } from "lucide-react";
import type { ClassCourseOptionsView } from "@/shared/api/classes";
import type { LearnerOrgTrainingView } from "@/shared/api/learner-org-training";
import type { OrganizationDetail } from "@/shared/api/organizations";
import type { MyOrganizationsView } from "@/shared/api/organizations";
import { requireVerifiedUser } from "@/server/auth/guards";
import { serverApiFetch, serverApiFetchOrNotFound } from "@/lib/api-server";
import { ROLE_LABEL } from "@/lib/organizations";
import { Badge } from "@/components/ui/badge";
import { OrganizationShell, type OrganizationSection } from "@/components/organizations/organization-shell";
import { signOutAction } from "@/server/auth/actions";
import { OrganizationInvites } from "@/components/organizations/organization-invites";
import { OrganizationOverview } from "@/components/organizations/organization-overview";
import { EducatorInstructorsPanel } from "@/components/organizations/educator-instructors-panel";
import { EducatorAnalyticsPanel } from "@/components/organizations/educator-analytics-panel";
import { CompanyCompliancePanel } from "@/components/organizations/company-compliance-panel";
import { CompanyAnalyticsPanel } from "@/components/organizations/company-analytics-panel";
import { OrganizationPeople } from "@/components/organizations/organization-people";
import { OrganizationSettings } from "@/components/organizations/organization-settings";
import { OrganizationBilling } from "@/components/organizations/organization-billing";
import { OrganizationCourses } from "@/components/organizations/organization-courses";
import { OrganizationReports } from "@/components/organizations/organization-reports";
import { OrganizationCampaigns } from "@/components/organizations/organization-campaigns";
import { OrganizationEnrollments } from "@/components/organizations/organization-enrollments";
import { OrganizationAuditLog } from "@/components/organizations/organization-audit-log";
import { OrganizationApprovals } from "@/components/organizations/organization-approvals";
import { OrganizationClasses } from "@/components/organizations/organization-classes";
import { OrganizationMonitoring } from "@/components/organizations/organization-monitoring";
import { OrganizationReviewsPanel } from "@/components/organizations/organization-reviews-panel";
import { OrganizationQuestionsPanel } from "@/components/organizations/organization-questions-panel";

export const metadata: Metadata = { title: "Organisation" };

export default async function OrganizationPage({ params, searchParams }: { params: Promise<{ organizationId: string }>; searchParams: Promise<{ tab?: string; billing?: string; learnerId?: string }> }) {
  const [{ organizationId }, query] = await Promise.all([params, searchParams]);
  const user = await requireVerifiedUser();
  const [detail, { organizations }] = await Promise.all([
    serverApiFetchOrNotFound<OrganizationDetail>(`/api/v1/organizations/${encodeURIComponent(organizationId)}`),
    serverApiFetch<MyOrganizationsView>("/api/v1/organizations"),
  ]);
  const isAdmin = detail.viewerRole === "ADMIN";
  const isMentor = detail.viewerRole === "MENTOR";
  const isStaff = isAdmin || isMentor;
  const [{ courses: options }, learnerTraining] = await Promise.all([
    isStaff
      ? serverApiFetch<ClassCourseOptionsView>(`/api/v1/teach/classes/course-options?organizationId=${encodeURIComponent(organizationId)}`).catch(() => ({ courses: [] }))
      : Promise.resolve({ courses: [] }),
    !isStaff
      ? serverApiFetch<LearnerOrgTrainingView>("/api/v1/learner/org-training").catch(() => null)
      : Promise.resolve(null),
  ]);
  const orgTraining = learnerTraining?.organizations.find((o) => o.id === detail.id) ?? null;

  const panels: OrganizationSection[] = [
    { key: "overview", label: "Overview", node: <OrganizationOverview detail={detail} options={options} viewerId={user.id} orgTraining={orgTraining} /> },
    ...(isAdmin || isMentor ? [{ key: "monitoring", label: "Monitoring", node: <OrganizationMonitoring detail={detail} /> }] : []),
    ...(isAdmin && detail.type === "EDUCATION" ? [{ key: "analytics", label: "Analytics", node: <EducatorAnalyticsPanel detail={detail} /> }] : []),
    ...(isAdmin && detail.type === "COMPANY" ? [{ key: "analytics", label: "Analytics", node: <CompanyAnalyticsPanel detail={detail} /> }] : []),
    { key: "classes", label: "Classes", node: <OrganizationClasses detail={detail} options={options} orgTraining={orgTraining} /> },
    ...(isAdmin || isMentor ? [{ key: "reviews", label: "Reviews", node: <OrganizationReviewsPanel key={query.learnerId ?? "all"} detail={detail} initialLearnerId={query.learnerId} /> }] : []),
    ...(isAdmin || isMentor ? [{ key: "questions", label: "Questions", node: <OrganizationQuestionsPanel key={query.learnerId ?? "all"} detail={detail} initialLearnerId={query.learnerId} /> }] : []),
    ...(isAdmin || isMentor ? [{ key: "people", label: "People", node: <OrganizationPeople detail={detail} viewerId={user.id} /> }] : []),
    ...(isAdmin || isMentor ? [{ key: "courses", label: "Courses", node: <OrganizationCourses detail={detail} /> }] : []),
    ...(isAdmin || isMentor ? [{ key: "reports", label: "Reports", node: <OrganizationReports detail={detail} /> }] : []),
    ...(isAdmin
      ? [
          { key: "enrollments", label: "Enrollments", node: <OrganizationEnrollments detail={detail} /> },
          ...(detail.type === "EDUCATION" ? [{ key: "instructors", label: "Instructors", node: <EducatorInstructorsPanel detail={detail} /> }] : []),
          ...(detail.type === "COMPANY" ? [{ key: "compliance", label: "Compliance", node: <CompanyCompliancePanel detail={detail} /> }] : []),
          ...(detail.type === "EDUCATION" ? [{ key: "campaigns", label: "Discounts", node: <OrganizationCampaigns detail={detail} /> }] : []),
          { key: "billing", label: "Billing", node: <OrganizationBilling detail={detail} courses={options} /> },
          { key: "approvals", label: "Approvals", node: <OrganizationApprovals detail={detail} viewerId={user.id} /> },
          { key: "audit", label: "Audit log", node: <OrganizationAuditLog detail={detail} /> },
          { key: "invites", label: "Invites", node: <OrganizationInvites detail={detail} /> },
          { key: "settings", label: "Settings", node: <OrganizationSettings detail={detail} /> },
        ]
      : []),
  ];

  return (
    <OrganizationShell user={user} signOutAction={signOutAction} organizations={organizations} organization={{ id: detail.id, type: detail.type }} sections={panels.map(({ key, label }) => ({ key, label }))} activeKey={query.tab ?? "overview"}>
      <div className="space-y-6">
      <header className="border-b border-border pb-6">
        <div className="flex items-start gap-4">
          <div
            aria-hidden
            className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#2434E0] text-white"
          >
            {detail.type === "COMPANY" ? <Building2 className="size-6" /> : <GraduationCap className="size-6" />}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
              {detail.type === "COMPANY" ? "Company training" : isStaff ? "Education workspace" : "Academy"}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{detail.name}</h1>
              <Badge variant="secondary">{detail.type === "COMPANY" ? "Company" : "Education"}</Badge>
              <Badge variant="outline">You are {detail.viewerRole === "ADMIN" ? "an" : "a"} {ROLE_LABEL[detail.viewerRole].toLowerCase()}</Badge>
            </div>
          </div>
        </div>
      </header>
      {query.billing === "paid" ? <p role="status" className="rounded-2xl border border-emerald-600/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">Payment confirmed. Your organization balance or seats will appear here shortly.</p> : null}
      {(panels.find((panel) => panel.key === (query.tab ?? "overview")) ?? panels[0])?.node}
      </div>
    </OrganizationShell>
  );
}
