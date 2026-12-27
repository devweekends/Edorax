import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2, GraduationCap } from "lucide-react";
import type { MyOrganizationsView } from "@/shared/api/organizations";
import { OrganizationShell } from "@/components/organizations/organization-shell";
import { signOutAction } from "@/server/auth/actions";
import { requireVerifiedUser } from "@/server/auth/guards";
import { serverApiFetch } from "@/lib/api-server";
import { countLabel, organizationHref, organizationRoleLabel } from "@/lib/organizations";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { JoinRequestStatus } from "@/components/organizations/join-request-status";

export const metadata: Metadata = { title: "Organisations" };

export default async function OrganizationsPage() {
  const user = await requireVerifiedUser();
  const { organizations, pendingJoinRequests } = await serverApiFetch<MyOrganizationsView>("/api/v1/organizations");

  if (organizations.length === 1 && pendingJoinRequests.length === 0) {
    redirect(organizationHref(organizations[0]!.id));
  }

  return (
    <OrganizationShell user={user} signOutAction={signOutAction} organizations={organizations}>
    <div>
      <header className="border-b border-border pb-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Workspace</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Organisations</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Choose an organization workspace to open.</p>
      </header>

      {pendingJoinRequests.length > 0 ? (
        <section aria-label="Pending organization join requests" className="mt-6 rounded-2xl border border-border bg-card p-4">
          <h2 className="font-semibold">Join requests awaiting approval</h2>
          <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
            {pendingJoinRequests.map((request) => <li key={request.organizationId} className="flex flex-wrap items-center justify-between gap-2"><span>{request.organizationName}</span><JoinRequestStatus organizationId={request.organizationId} status={request.status} /></li>)}
          </ul>
        </section>
      ) : null}

      {organizations.length > 0 ? (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {organizations.map((org) => (
            <li key={org.id} className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgb(10_15_44/4%)]">
              <div className="flex items-start gap-3">
                <div
                  aria-hidden
                  className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#2434E0] text-white"
                >
                  {org.type === "COMPANY" ? <Building2 className="size-5" /> : <GraduationCap className="size-5" />}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <h2 className="text-lg font-semibold leading-snug tracking-tight text-foreground">{org.name}</h2>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="outline">{org.type === "COMPANY" ? "Company" : "Education"}</Badge>
                    <Badge variant="secondary">{organizationRoleLabel(org.role, org.type)}</Badge>
                  </div>
                </div>
              </div>
              {org.role !== "LEARNER" ? (
                <p className="text-sm text-muted-foreground">
                  {countLabel(org.memberCount, "member", "members")} · {countLabel(org.classCount, org.type === "COMPANY" ? "team" : "class", org.type === "COMPANY" ? "teams" : "classes")}
                </p>
              ) : null}
              <div className="mt-auto">
                <Link href={organizationHref(org.id)} className={buttonVariants({ size: "sm" })}>
                  Open
                </Link>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-8 flex flex-col items-center rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-2xl border bg-background">
            <Building2 className="size-5 text-muted-foreground" aria-hidden />
          </span>
          <h2 className="mt-4 text-base font-semibold">You are not in an organisation yet</h2>
          <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">An Edorax platform admin creates organizations and assigns the first mentor. You can join when they send you an invite or enable your verified email domain.</p>
          <Link href="/dashboard" className={buttonVariants({ size: "sm", variant: "outline", className: "mt-5" })}>
            Back to personal account
          </Link>
        </div>
      )}
    </div>
    </OrganizationShell>
  );
}
