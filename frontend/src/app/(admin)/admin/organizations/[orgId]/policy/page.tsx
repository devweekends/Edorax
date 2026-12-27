import type { OrganizationPolicyView } from "@/shared/api/organizations";
import { serverApiFetchOrNotFound } from "@/lib/api-server";
import { OrganizationPolicyOverrides } from "@/components/admin/organization-policy-overrides";
import { AdminBackLink, AdminPageHeader } from "@/components/admin/admin-ui";

export default async function AdminOrganizationPolicyPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const policy = await serverApiFetchOrNotFound<OrganizationPolicyView>(`/api/v1/admin/organizations/${encodeURIComponent(orgId)}/policy-overrides`);
  return <div className="space-y-6"><AdminBackLink href={`/admin/organizations/${encodeURIComponent(orgId)}`}>← Back to organization</AdminBackLink><AdminPageHeader eyebrow="Organization controls" title="Policy overrides" description="Set platform-managed policy values for this organization. Enabled values override its own settings." /><OrganizationPolicyOverrides organizationId={orgId} initial={policy} /></div>;
}
