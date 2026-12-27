import type { OrganizationPolicySettings, OrganizationPolicyView } from "../../shared/api/organizations.js";
import type { SessionUser } from "../../types/auth.js";
import { prisma } from "../../db/prisma.js";
import type { Prisma } from "../../generated/prisma/index.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { requireMembership, requireOrganizationAdmin } from "./members.js";
import { hasOrganizationRemoval, lockOrganizationMemberships } from "./membership-state.js";

const DEFAULTS: OrganizationPolicySettings = {
  joinMode: "DOMAIN_AUTO_JOIN",
  instructorsCanCreateClasses: true,
  learnersCanJoinClasses: true,
  fullSeatBehavior: "UNPAID_JOIN",
  reportsEnabled: true,
  csvExportsEnabled: true,
};

type PolicyRow = {
  id: string;
  organizationId: string;
  joinMode: OrganizationPolicySettings["joinMode"];
  instructorsCanCreateClasses: boolean;
  learnersCanJoinClasses: boolean;
  fullSeatBehavior: OrganizationPolicySettings["fullSeatBehavior"];
  reportsEnabled: boolean;
  csvExportsEnabled: boolean;
  platformOverrides: Prisma.JsonValue | null;
  version: number;
};

function settingsFrom(row: PolicyRow): OrganizationPolicySettings {
  return {
    joinMode: row.joinMode,
    instructorsCanCreateClasses: row.instructorsCanCreateClasses,
    learnersCanJoinClasses: row.learnersCanJoinClasses,
    fullSeatBehavior: row.fullSeatBehavior,
    reportsEnabled: row.reportsEnabled,
    csvExportsEnabled: row.csvExportsEnabled,
  };
}

function validOverrides(value: Prisma.JsonValue | null): Partial<OrganizationPolicySettings> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const result: Partial<OrganizationPolicySettings> = {};
  if (raw.joinMode === "INVITE_ONLY" || raw.joinMode === "APPROVAL_REQUIRED" || raw.joinMode === "DOMAIN_AUTO_JOIN") result.joinMode = raw.joinMode;
  if (typeof raw.instructorsCanCreateClasses === "boolean") result.instructorsCanCreateClasses = raw.instructorsCanCreateClasses;
  if (typeof raw.learnersCanJoinClasses === "boolean") result.learnersCanJoinClasses = raw.learnersCanJoinClasses;
  if (raw.fullSeatBehavior === "REJECT" || raw.fullSeatBehavior === "UNPAID_JOIN") result.fullSeatBehavior = raw.fullSeatBehavior;
  if (typeof raw.reportsEnabled === "boolean") result.reportsEnabled = raw.reportsEnabled;
  if (typeof raw.csvExportsEnabled === "boolean") result.csvExportsEnabled = raw.csvExportsEnabled;
  return result;
}

function view(row: PolicyRow): OrganizationPolicyView {
  const settings = settingsFrom(row);
  const platformOverrides = validOverrides(row.platformOverrides);
  return { settings, platformOverrides, effective: { ...settings, ...platformOverrides }, version: row.version };
}

export async function getOrganizationPolicy(organizationId: string): Promise<OrganizationPolicyView> {
  const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } });
  if (!organization) throw new NotFoundError("Organization not found.");
  const existing = await prisma.organizationPolicy.findUnique({ where: { organizationId } });
  if (existing) return view(existing as PolicyRow);
  try {
    const created = await prisma.organizationPolicy.create({ data: { organizationId } });
    const initial = settingsFrom(created as PolicyRow);
    await prisma.organizationPolicyRevision.create({ data: {
      policyId: created.id,
      version: created.version,
      source: "DEFAULT",
      snapshot: revisionSnapshot(initial, {}),
    } });
    return view(created as PolicyRow);
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    const raced = await prisma.organizationPolicy.findUnique({ where: { organizationId } });
    if (!raced) throw error;
    return view(raced as PolicyRow);
  }
}

export async function getMyOrganizationPolicy(user: SessionUser, organizationId: string) {
  await requireMembership(user, organizationId);
  return getOrganizationPolicy(organizationId);
}

export async function requestOrganizationJoin(user: SessionUser, organizationId: string) {
  const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, emailDomain: true } });
  if (!organization) throw new NotFoundError("Organization not found.");
  const policy = await getOrganizationPolicy(organizationId);
  if (policy.effective.joinMode !== "APPROVAL_REQUIRED") throw new ConflictError("This organization is not accepting domain-based join requests.");
  const domain = user.email.toLowerCase().split("@")[1];
  if (!user.emailVerified || !organization.emailDomain || domain !== organization.emailDomain) {
    throw new ForbiddenError("A verified email address on the organization’s domain is required.", "ORGANIZATION_DOMAIN_REQUIRED");
  }
  const request = await prisma.$transaction(async (tx) => {
    await lockOrganizationMemberships(tx, organizationId);
    if (await hasOrganizationRemoval(organizationId, user.id, tx)) {
      throw new ForbiddenError("Ask an organization admin for an invite to rejoin.", "ORGANIZATION_REENTRY_REQUIRES_INVITE");
    }
    const member = await tx.organizationMember.findUnique({ where: { organizationId_userId: { organizationId, userId: user.id } }, select: { id: true } });
    if (member) throw new ConflictError("You are already a member of this organization.");
    return tx.organizationJoinRequest.upsert({
      where: { organizationId_userId: { organizationId, userId: user.id } },
      create: { organizationId, userId: user.id },
      update: { status: "PENDING", createdAt: new Date(), resolvedAt: null, resolvedById: null },
      select: { id: true, status: true, createdAt: true },
    });
  });
  return { organizationId, requestId: request.id, status: request.status, createdAt: request.createdAt.toISOString() };
}

export async function resolveOrganizationJoinRequest(user: SessionUser, organizationId: string, requestId: string, approved: boolean) {
  await requireOrganizationAdmin(user, organizationId);
  return prisma.$transaction(async (tx) => {
    await lockOrganizationMemberships(tx, organizationId);
    const request = await tx.organizationJoinRequest.findFirst({ where: { id: requestId, organizationId, status: "PENDING" }, select: { id: true, userId: true, createdAt: true } });
    if (!request) throw new NotFoundError("Pending join request not found.");
    const removal = await tx.organizationMemberRemoval.findUnique({
      where: { organizationId_userId: { organizationId, userId: request.userId } },
      select: { removedAt: true },
    });
    if (approved && removal && request.createdAt <= removal.removedAt) {
      throw new ForbiddenError("This request is from before the person was removed. Ask them to request again, or send a fresh invite.", "ORGANIZATION_REENTRY_REQUIRES_INVITE");
    }
    const claimed = await tx.organizationJoinRequest.updateMany({
      where: { id: request.id, status: "PENDING" },
      data: { status: approved ? "APPROVED" : "REJECTED", resolvedAt: new Date(), resolvedById: user.id },
    });
    if (!claimed.count) throw new ConflictError("This join request was already resolved.");
    if (approved) {
      await tx.organizationMemberRemoval.deleteMany({ where: { organizationId, userId: request.userId } });
      await tx.organizationMember.upsert({
        where: { organizationId_userId: { organizationId, userId: request.userId } },
        create: { organizationId, userId: request.userId, role: "LEARNER" },
        update: {},
      });
    }
    await tx.organizationAuditEvent.create({ data: {
      organizationId,
      actorId: user.id,
      action: approved ? "member.join-request-approved" : "member.join-request-rejected",
      summary: `${approved ? "Approved" : "Rejected"} an organization join request.`,
      metadata: { requestId, userId: request.userId },
    } });
    return { requestId, userId: request.userId, status: approved ? "APPROVED" as const : "REJECTED" as const };
  });
}

function revisionSnapshot(settings: OrganizationPolicySettings, overrides: Partial<OrganizationPolicySettings>) {
  return { settings, platformOverrides: overrides, effective: { ...settings, ...overrides } } as Prisma.InputJsonValue;
}

export async function updateOrganizationPolicy(user: SessionUser, organizationId: string, settings: OrganizationPolicySettings) {
  await requireOrganizationAdmin(user, organizationId);
  await getOrganizationPolicy(organizationId);
  const current = await prisma.organizationPolicy.findUniqueOrThrow({ where: { organizationId } });
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.organizationPolicy.update({
      where: { id: current.id },
      data: { ...settings, version: { increment: 1 } },
    });
    const effectiveSettings = settingsFrom(row);
    const overrides = validOverrides(row.platformOverrides);
    const nextVersion = row.version;
    await tx.organizationPolicyRevision.create({ data: {
      policyId: row.id,
      version: nextVersion,
      source: "ORGANIZATION",
      actorId: user.id,
      snapshot: revisionSnapshot(effectiveSettings, overrides),
    } });
    await tx.organizationAuditEvent.create({ data: {
      organizationId,
      actorId: user.id,
      action: "policy.updated",
      summary: `Organization policies updated to version ${nextVersion}.`,
      metadata: { version: nextVersion, effective: { ...effectiveSettings, ...overrides } },
    } });
    return row;
  });
  return view(updated as PolicyRow);
}

export async function setPlatformPolicyOverrides(
  organizationId: string,
  actorId: string,
  overrides: Partial<OrganizationPolicySettings>,
): Promise<OrganizationPolicyView> {
  const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } });
  if (!organization) throw new NotFoundError("Organization not found.");
  await getOrganizationPolicy(organizationId);
  const current = await prisma.organizationPolicy.findUniqueOrThrow({ where: { organizationId } });
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.organizationPolicy.update({
      where: { id: current.id },
      data: { platformOverrides: overrides as Prisma.InputJsonValue, version: { increment: 1 } },
    });
    const settings = settingsFrom(row as PolicyRow);
    const nextOverrides = validOverrides(row.platformOverrides);
    await tx.organizationPolicyRevision.create({ data: {
      policyId: row.id,
      version: row.version,
      source: "PLATFORM",
      actorId,
      snapshot: revisionSnapshot(settings, nextOverrides),
    } });
    await tx.organizationAuditEvent.create({ data: {
      organizationId,
      actorId,
      action: "policy.platform-override-updated",
      summary: `Platform policy overrides updated to version ${row.version}.`,
      metadata: { version: row.version, effective: { ...settings, ...nextOverrides } },
    } });
    return row;
  });
  return view(updated as PolicyRow);
}

export const defaultOrganizationPolicy = DEFAULTS;
