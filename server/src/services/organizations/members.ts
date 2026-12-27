import { randomBytes } from "node:crypto";
import {
  ORGANIZATION_ERROR_CODES,
  type AcceptOrganizationInviteResult,
  type MyOrganizationsView,
  type OrganizationDetail,
  type OrganizationInvitePreview,
  type OrganizationInviteRow,
  type OrganizationInviteState,
  type OrganizationRole,
} from "../../shared/api/organizations.js";
import { prisma } from "../../db/prisma.js";
import type { SessionUser } from "../../types/auth.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { appBaseUrl } from "../email/send.js";
import { recordOrganizationEvent } from "./audit.js";
import { getOrganizationPolicy } from "./policies.js";
import { hasOrganizationRemoval, lockOrganizationMemberships } from "./membership-state.js";

// Organisations people run themselves. The creator becomes an ADMIN; admins invite
// teachers with single-use links. Membership never changes a person's platform role:
// an organisation teacher may run classes for the organisation, and nothing else that
// the instructor role allows (publishing to the catalog, selling courses, payouts).
// API credentials, credits and free course access stay with platform admins.

const INVITE_DAYS = 14;
const ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const iso = (value: Date | null) => value?.toISOString() ?? null;

export function organizationInviteUrl(token: string): string {
  return `${appBaseUrl()}/org-invite/${token}`;
}

/** The viewer's membership, or 404 when they are not in it: an organisation's existence is not their business. */
export async function requireMembership(user: SessionUser, organizationId: string) {
  const member = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId: user.id } },
    select: { role: true },
  });
  if (!member) throw new NotFoundError("Organisation not found");
  return member;
}

/**
 * Education organizations teach their own students and may sell to the public (b2b2c). Company organizations
 * are internal training only: employees take the organization's courses on paid seats, so nothing is sold
 * to the public and there is no seller wallet, campaign or coupon to manage.
 */
export async function requireEducationOrganization(organizationId: string, what: string) {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { type: true } });
  if (!org) throw new NotFoundError("Organization not found.");
  if (org.type === "COMPANY") throw new ForbiddenError(`Company workspaces are for internal training, so ${what} is not available.`, "ORGANIZATION_TYPE_NOT_ALLOWED");
}

export async function requireOrganizationAdmin(user: SessionUser, organizationId: string) {
  const member = await requireMembership(user, organizationId);
  if (member.role !== "ADMIN") throw new ForbiddenError("Only an organisation admin can do this.", "ORGANIZATION_ADMIN_REQUIRED");
  return member;
}

/** True when the person teaches or runs at least one organisation, which opens the class tools to them. */
export async function hasOrganizationTeachingRole(userId: string): Promise<boolean> {
  return (await prisma.organizationMember.count({ where: { userId, role: { in: ["ADMIN", "MENTOR"] } } })) > 0;
}

export async function hasOrganizationMentoringRole(userId: string): Promise<boolean> {
  return (await prisma.organizationMember.count({ where: { userId, role: { in: ["ADMIN", "MENTOR"] } } })) > 0;
}

// ─── Mine ────────────────────────────────────────────────────────────────────

export async function listMyOrganizations(user: SessionUser): Promise<MyOrganizationsView> {
  const domain = user.emailVerified ? user.email.toLowerCase().split("@")[1] : null;
  if (domain) {
    const org = await prisma.organization.findUnique({ where: { emailDomain: domain }, select: { id: true, policy: { select: { joinMode: true, platformOverrides: true } } } });
    const overrides = org?.policy?.platformOverrides;
    const effectiveJoinMode = overrides && typeof overrides === "object" && !Array.isArray(overrides) && (overrides as Record<string, unknown>).joinMode
      ? (overrides as Record<string, unknown>).joinMode
      : org?.policy?.joinMode ?? "DOMAIN_AUTO_JOIN";
    if (org && effectiveJoinMode === "DOMAIN_AUTO_JOIN") {
      await prisma.$transaction(async (tx) => {
        await lockOrganizationMemberships(tx, org.id);
        if (await hasOrganizationRemoval(org.id, user.id, tx)) return;
        await tx.organizationMember.upsert({
          where: { organizationId_userId: { organizationId: org.id, userId: user.id } },
          create: { organizationId: org.id, userId: user.id, role: "LEARNER" },
          update: {},
        });
      });
    }
    if (org && effectiveJoinMode === "APPROVAL_REQUIRED") {
      await prisma.$transaction(async (tx) => {
        await lockOrganizationMemberships(tx, org.id);
        if (await hasOrganizationRemoval(org.id, user.id, tx)) return;
        const member = await tx.organizationMember.findUnique({ where: { organizationId_userId: { organizationId: org.id, userId: user.id } }, select: { id: true } });
        if (!member) await tx.organizationJoinRequest.upsert({ where: { organizationId_userId: { organizationId: org.id, userId: user.id } }, create: { organizationId: org.id, userId: user.id }, update: {} });
      });
    }
  }
  const memberships = await prisma.organizationMember.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      select: {
        role: true,
        organization: { select: { id: true, name: true, type: true, _count: { select: { members: true, classes: true } } } },
      },
    });
  const pendingJoinRequests = await prisma.organizationJoinRequest.findMany({
    where: { userId: user.id, status: { in: ["PENDING", "REJECTED"] } },
    orderBy: { createdAt: "desc" },
    select: { organizationId: true, status: true, createdAt: true, organization: { select: { name: true } } },
  });
  return {
    organizations: memberships.map(({ role, organization }) => ({
      id: organization.id,
      name: organization.name,
      type: organization.type,
      role,
      memberCount: organization._count.members,
      classCount: organization._count.classes,
    })),
    pendingJoinRequests: pendingJoinRequests.map((request) => ({ organizationId: request.organizationId, organizationName: request.organization.name, status: request.status as "PENDING" | "REJECTED", createdAt: request.createdAt.toISOString() })),
  };
}

export async function renameOrganization(user: SessionUser, organizationId: string, name: string): Promise<OrganizationDetail> {
  await requireOrganizationAdmin(user, organizationId);
  await prisma.organization.update({ where: { id: organizationId }, data: { name } });
  return loadOrganization(user, organizationId);
}

export async function updateOrganizationBillingProfile(user: SessionUser, organizationId: string, input: { billingEmail: string | null; purchaseOrder: string | null }): Promise<OrganizationDetail> {
  await requireOrganizationAdmin(user, organizationId);
  await prisma.organization.update({ where: { id: organizationId }, data: {
    billingEmail: input.billingEmail?.toLowerCase() ?? null,
    purchaseOrder: input.purchaseOrder?.trim() || null,
  } });
  return loadOrganization(user, organizationId);
}

export async function setOrganizationEmailDomain(user: SessionUser, organizationId: string, emailDomain: string | null): Promise<OrganizationDetail> {
  await requireOrganizationAdmin(user, organizationId);
  const normalized = emailDomain?.trim().toLowerCase().replace(/^@/, "") || null;
  if (normalized && (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(normalized) || normalized.includes(".."))) throw new ConflictError("Enter a valid email domain.");
  try {
    await prisma.organization.update({ where: { id: organizationId }, data: { emailDomain: normalized } });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new ConflictError("That email domain is already connected to another organization.", "DOMAIN_IN_USE");
    throw error;
  }
  return loadOrganization(user, organizationId);
}

export async function setOrganizationCourseAccess(user: SessionUser, organizationId: string, courseId: string, input: { setting: "PUBLIC" | "ORGANIZATION" | "DRAFT"; pricingType: "FREE" | "PAID"; priceCents: number; currency: string; internalPricingType?: "FREE" | "PAID"; internalPriceCents?: number }) {
  await requireOrganizationAdmin(user, organizationId);
  if (input.setting === "PUBLIC") await requireEducationOrganization(organizationId, "selling a course to the public");
  const course = await prisma.course.findFirst({ where: { id: courseId, organizationId }, select: { id: true, slug: true, status: true, visibility: true } });
  if (!course) throw new NotFoundError("Organization course not found.");
  // Internal only: one price, paid by members. Internal and external (PUBLIC): the regular price is the
  // external one and a second price applies to members. Anything else clears the member price.
  const bothAudiences = input.setting === "PUBLIC" || (input.setting === "DRAFT" && course.visibility === "PUBLIC");
  const internalType = bothAudiences ? input.internalPricingType ?? input.pricingType : null;
  const pricingData = {
    pricingType: input.pricingType, priceCents: input.pricingType === "PAID" ? input.priceCents : 0, currency: input.currency.toUpperCase(),
    internalPricingType: internalType,
    internalPriceCents: internalType === null ? null : internalType === "PAID" ? input.internalPriceCents ?? input.priceCents : 0,
  };
  if (input.setting === "DRAFT") {
    await prisma.course.update({ where: { id: courseId }, data: { status: "DRAFT", ...pricingData } });
  } else {
    await prisma.course.update({ where: { id: courseId }, data: { visibility: input.setting, ...pricingData } });
    if (course.status !== "PUBLISHED") {
      const { publishCourse } = await import("../teach/courses.js");
      await publishCourse(user, courseId);
    }
  }
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "course.access-changed", summary: `Changed ${course.slug} access to ${input.setting} and pricing to ${input.pricingType}.`, metadata: { courseId, ...input } });
  return { courseId, ...input };
}

/** Apply one audience and price to several organization courses. Each course succeeds or fails on its own. */
export async function setOrganizationCoursesAccessBulk(
  user: SessionUser,
  organizationId: string,
  input: { courseIds: string[]; setting: "PUBLIC" | "ORGANIZATION" | "DRAFT"; pricingType?: "FREE" | "PAID"; priceCents?: number; currency?: string; internalPricingType?: "FREE" | "PAID"; internalPriceCents?: number },
) {
  await requireOrganizationAdmin(user, organizationId);
  const courseIds = [...new Set(input.courseIds)];
  const updated: string[] = [];
  const failed: Array<{ courseId: string; message: string }> = [];
  for (const courseId of courseIds) {
    try {
      if (input.setting === "DRAFT" && input.pricingType === undefined) {
        // Unpublish only; prices stay as they are.
        const course = await prisma.course.findFirst({ where: { id: courseId, organizationId }, select: { slug: true } });
        if (!course) throw new NotFoundError("Organization course not found.");
        await prisma.course.update({ where: { id: courseId }, data: { status: "DRAFT" } });
        await recordOrganizationEvent({ organizationId, actorId: user.id, action: "course.access-changed", summary: `Changed ${course.slug} access to DRAFT.`, metadata: { courseId, setting: "DRAFT" } });
      } else {
        await setOrganizationCourseAccess(user, organizationId, courseId, {
          setting: input.setting, pricingType: input.pricingType ?? "FREE", priceCents: input.priceCents ?? 0, currency: input.currency ?? "USD",
          internalPricingType: input.internalPricingType, internalPriceCents: input.internalPriceCents,
        });
      }
      updated.push(courseId);
    } catch (error) {
      failed.push({ courseId, message: error instanceof Error ? error.message : "Could not update this course." });
    }
  }
  return { updated, failed };
}

// ─── One organisation ────────────────────────────────────────────────────────

export async function loadOrganization(user: SessionUser, organizationId: string, now = new Date()): Promise<OrganizationDetail> {
  const { role } = await requireMembership(user, organizationId);
  const isAdmin = role === "ADMIN";
  const policy = await getOrganizationPolicy(organizationId);

  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: {
      id: true,
      name: true,
      type: true,
      createdAt: true,
      creditBalance: true,
      billingEmail: true,
      purchaseOrder: true,
      emailDomain: true,
      apiCredentials: isAdmin ? { where: { active: true }, orderBy: { createdAt: "desc" }, take: 1, select: { accessKey: true } } : false,
      creditPurchases: isAdmin ? { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, kind: true, credits: true, seatQuantity: true, amountCents: true, currency: true, status: true, createdAt: true, paidAt: true } } : false,
      members: {
        orderBy: { createdAt: "asc" },
        select: { userId: true, role: true, createdAt: true, user: { select: { name: true, email: true, image: true } } },
      },
      invites: isAdmin
        ? { where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: "desc" } }
        : false,
      classes: {
        orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
        select: {
          id: true, name: true, teacherId: true, archivedAt: true, startsAt: true, endsAt: true,
          teacher: { select: { name: true, email: true, image: true } },
          _count: { select: { members: true } },
          courses: { orderBy: { order: "asc" }, select: { course: { select: { id: true, slug: true, title: true, coverUrl: true } } } },
        },
      },
      ownedCourses: { orderBy: { title: "asc" }, select: { id: true, slug: true, title: true, coverUrl: true, status: true, visibility: true, pricingType: true, priceCents: true, currency: true, internalPricingType: true, internalPriceCents: true } },
    },
  });
  const pendingJoinRequests = isAdmin ? await prisma.organizationJoinRequest.findMany({
    where: { organizationId, status: "PENDING" },
    orderBy: { createdAt: "asc" },
    select: { id: true, userId: true, createdAt: true, user: { select: { name: true, email: true } } },
  }) : [];

  // Learners and recent activity across every class the organisation runs.
  const classIds = organization.classes.map((item) => item.id);
  const [classMembers, classCourses] = classIds.length
    ? await Promise.all([
        prisma.teachingClassMember.findMany({ where: { classId: { in: classIds } }, select: { classId: true, userId: true } }),
        prisma.teachingClassCourse.findMany({ where: { classId: { in: classIds } }, select: { courseId: true } }),
      ])
    : [[], []];

  const classesByUser = new Map<string, Set<string>>();
  for (const cls of organization.classes) {
    let set = classesByUser.get(cls.teacherId);
    if (!set) {
      set = new Set<string>();
      classesByUser.set(cls.teacherId, set);
    }
    set.add(cls.id);
  }
  for (const cm of classMembers) {
    let set = classesByUser.get(cm.userId);
    if (!set) {
      set = new Set<string>();
      classesByUser.set(cm.userId, set);
    }
    set.add(cm.classId);
  }
  const learnerIds = [...new Set(classMembers.map((item) => item.userId))];
  const courseIds = [...new Set(classCourses.map((item) => item.courseId))];
  const active = learnerIds.length && courseIds.length
    ? await prisma.enrollment.findMany({
        where: { userId: { in: learnerIds }, courseId: { in: courseIds }, lastActiveAt: { gte: new Date(now.getTime() - ACTIVE_WINDOW_MS) } },
        distinct: ["userId"],
        select: { userId: true },
      })
    : [];

  const classesByTeacher = new Map<string, number>();
  for (const item of organization.classes) classesByTeacher.set(item.teacherId, (classesByTeacher.get(item.teacherId) ?? 0) + 1);

  const invites: OrganizationInviteRow[] = (organization.invites || []).map((invite) => ({
    id: invite.id,
    role: invite.role,
    email: invite.email,
    url: organizationInviteUrl(invite.token),
    expiresAt: invite.expiresAt.toISOString(),
    createdAt: invite.createdAt.toISOString(),
  }));

  return {
    id: organization.id,
    name: organization.name,
    type: organization.type,
    viewerRole: role,
    creditBalance: isAdmin ? organization.creditBalance : 0,
    billingEmail: isAdmin ? organization.billingEmail : null,
    purchaseOrder: isAdmin ? organization.purchaseOrder : null,
    emailDomain: isAdmin ? organization.emailDomain : null,
    policy: isAdmin ? policy : { settings: policy.effective, platformOverrides: {}, effective: policy.effective, version: policy.version },
    activeApiKey: isAdmin ? (organization.apiCredentials || [])[0]?.accessKey ?? null : null,
    creditPurchases: (organization.creditPurchases || []).map((purchase) => ({ ...purchase, createdAt: purchase.createdAt.toISOString(), paidAt: iso(purchase.paidAt) })),
    courses: isAdmin ? organization.ownedCourses : organization.ownedCourses.filter((course) => course.status === "PUBLISHED"),
    createdAt: organization.createdAt.toISOString(),
    stats: {
      teachers: organization.members.length,
      classes: organization.classes.filter((item) => item.archivedAt === null).length,
      learners: learnerIds.length,
      activeLearners7d: active.length,
    },
    members: (role === "LEARNER"
      ? organization.members.filter((member) => member.userId === user.id || member.role !== "LEARNER")
      : organization.members
    ).map((member) => ({
      userId: member.userId,
      name: member.user.name ?? "Unnamed",
      email: member.userId === user.id || (isAdmin) || (role !== "LEARNER" && policy.effective.reportsEnabled) ? member.user.email : null,
      image: member.user.image ?? null,
      role: member.role,
      joinedAt: member.createdAt.toISOString(),
      classCount: classesByTeacher.get(member.userId) ?? 0,
      classIds: role === "LEARNER" ? [] : Array.from(classesByUser.get(member.userId) ?? []),
    })),
    invites,
    pendingJoinRequests: pendingJoinRequests.map((request) => ({ id: request.id, userId: request.userId, name: request.user.name ?? "Unnamed", email: request.user.email, createdAt: request.createdAt.toISOString() })),
    classes: organization.classes.map((item) => ({
      id: item.id,
      name: item.name,
      teacher: { id: item.teacherId, name: item.teacher.name ?? "Unnamed", image: item.teacher.image ?? null },
      memberCount: item._count.members,
      courses: item.courses.map((entry) => entry.course),
      archived: item.archivedAt !== null,
      startsAt: iso(item.startsAt),
      endsAt: iso(item.endsAt),
      canOpen: isAdmin || item.teacherId === user.id,
    })),
  };
}

// ─── Members ─────────────────────────────────────────────────────────────────

export async function changeMemberRole(user: SessionUser, organizationId: string, userId: string, role: OrganizationRole): Promise<OrganizationDetail> {
  await requireOrganizationAdmin(user, organizationId);
  await prisma.$transaction(async (tx) => {
    await lockOrganizationMemberships(tx, organizationId);
    const member = await tx.organizationMember.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
    if (!member) throw new NotFoundError("That person is not in this organisation.");
    if (member.role === "ADMIN" && role !== "ADMIN") {
      const others = await tx.organizationMember.count({ where: { organizationId, role: "ADMIN", userId: { not: userId } } });
      if (others === 0) throw new ConflictError("Every organisation needs at least one admin. Make someone else an admin first.", ORGANIZATION_ERROR_CODES.LAST_ADMIN);
    }
    await tx.organizationMember.update({ where: { id: member.id }, data: { role } });
    await tx.organizationAuditEvent.create({ data: { organizationId, actorId: user.id, action: "role.changed", summary: `Changed ${member.userId}'s role from ${member.role} to ${role}.`, metadata: { userId, from: member.role, to: role } } });
  });
  return loadOrganization(user, organizationId);
}

/**
 * An admin removes someone, or a member leaves (userId is their own). Their classes stay
 * with the organisation, where admins can still open them; the person loses access to them.
 */
export async function removeMember(user: SessionUser, organizationId: string, userId: string): Promise<void> {
  if (userId === user.id) await requireMembership(user, organizationId);
  else await requireOrganizationAdmin(user, organizationId);
  await prisma.$transaction(async (tx) => {
    await lockOrganizationMemberships(tx, organizationId);
    const member = await tx.organizationMember.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
    if (!member) throw new NotFoundError("That person is not in this organisation.");
    if (member.role === "ADMIN") {
      const others = await tx.organizationMember.count({ where: { organizationId, role: "ADMIN", userId: { not: userId } } });
      if (others === 0) throw new ConflictError("Every organisation needs at least one admin. Make someone else an admin first.", ORGANIZATION_ERROR_CODES.LAST_ADMIN);
    }
    await tx.organizationMemberRemoval.upsert({
      where: { organizationId_userId: { organizationId, userId } },
      create: { organizationId, userId, removedById: user.id },
      update: { removedById: user.id, removedAt: new Date() },
    });
    await tx.teachingClassMember.deleteMany({ where: { userId, class: { organizationId } } });
    await tx.organizationSeatAssignment.deleteMany({ where: { organizationId, userId, classId: null } });
    // Stale invites and join requests must not bring a removed person back, possibly as admin.
    const removedUser = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (removedUser?.email) {
      await tx.organizationInvite.updateMany({
        where: { organizationId, email: removedUser.email.toLowerCase(), acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await tx.organizationJoinRequest.updateMany({
      where: { organizationId, userId, status: "PENDING" },
      data: { status: "REJECTED", resolvedAt: new Date(), resolvedById: user.id },
    });
    // Organization-funded access ends with membership, so the seat can go to someone else.
    // A course the person paid for themselves has no organizationId and stays theirs.
    await tx.enrollment.updateMany({
      where: { organizationId, userId, lifecycle: { in: ["ACTIVE", "COMPLETED"] } },
      data: { lifecycle: "CANCELLED", status: "DROPPED" },
    });
    await tx.organizationMember.delete({ where: { id: member.id } });
    await tx.organizationAuditEvent.create({
      data: {
        organizationId,
        actorId: user.id,
        action: "member.removed",
        summary: user.id === userId ? "A member left the organization." : "An organization admin removed a member.",
        metadata: { userId },
      },
    });
  });
}

// ─── Invites ─────────────────────────────────────────────────────────────────

export async function createInvite(
  user: SessionUser,
  organizationId: string,
  input: { role: OrganizationRole; email?: string | null }
): Promise<OrganizationInviteRow> {
  await requireOrganizationAdmin(user, organizationId);
  const invite = await prisma.organizationInvite.create({
    data: {
      organizationId,
      token: randomBytes(24).toString("base64url"),
      role: input.role,
      email: input.email?.toLowerCase() ?? null,
      invitedById: user.id,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return {
    id: invite.id,
    role: invite.role,
    email: invite.email,
    url: organizationInviteUrl(invite.token),
    expiresAt: invite.expiresAt.toISOString(),
    createdAt: invite.createdAt.toISOString(),
  };
}

export async function createBulkInvites(user: SessionUser, organizationId: string, input: { role: OrganizationRole; emails: string[] }): Promise<OrganizationInviteRow[]> {
  await requireOrganizationAdmin(user, organizationId);
  const emails = [...new Set(input.emails.map((value) => value.trim().toLowerCase()))];
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000);
  const rows = await prisma.$transaction(emails.map((email) => prisma.organizationInvite.create({
    data: { organizationId, token: randomBytes(24).toString("base64url"), role: input.role, email, invitedById: user.id, expiresAt },
  })));
  return rows.map((invite) => ({ id: invite.id, role: invite.role, email: invite.email, url: organizationInviteUrl(invite.token), expiresAt: invite.expiresAt.toISOString(), createdAt: invite.createdAt.toISOString() }));
}

export async function revokeInvite(user: SessionUser, organizationId: string, inviteId: string): Promise<void> {
  await requireOrganizationAdmin(user, organizationId);
  const revoked = await prisma.organizationInvite.updateMany({
    where: { id: inviteId, organizationId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (!revoked.count) throw new NotFoundError("That invite is not open.");
}

const inviteInclude = { organization: { select: { id: true, name: true } }, invitedBy: { select: { name: true } } } as const;

function inviteState(invite: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now = new Date()): OrganizationInviteState {
  if (invite.acceptedAt) return "accepted";
  if (invite.revokedAt) return "revoked";
  if (invite.expiresAt <= now) return "expired";
  return "valid";
}

export async function getInvitePreview(token: string): Promise<OrganizationInvitePreview> {
  const invite = await prisma.organizationInvite.findUnique({ where: { token }, include: inviteInclude });
  if (!invite) throw new NotFoundError("This invite link does not exist.");
  return {
    state: inviteState(invite),
    organization: invite.organization,
    role: invite.role,
    email: invite.email,
    invitedByName: invite.invitedBy?.name ?? null,
  };
}

/** Uses the invite once. An existing organisation admin keeps admin access. */
export async function acceptInvite(user: SessionUser, token: string): Promise<AcceptOrganizationInviteResult> {
  const invite = await prisma.organizationInvite.findUnique({ where: { token } });
  if (!invite) throw new NotFoundError("This invite link does not exist.");
  const state = inviteState(invite);
  if (state === "accepted") throw new ConflictError("This invite has already been used.", ORGANIZATION_ERROR_CODES.INVITE_ACCEPTED);
  if (state === "revoked") throw new ConflictError("This invite was cancelled.", ORGANIZATION_ERROR_CODES.INVITE_REVOKED);
  if (state === "expired") throw new ConflictError("This invite has expired. Ask for a new one.", ORGANIZATION_ERROR_CODES.INVITE_EXPIRED);
  if (invite.email && invite.email !== user.email.toLowerCase()) {
    throw new ForbiddenError(`This invite is for ${invite.email}. Sign in with that address to accept it.`, ORGANIZATION_ERROR_CODES.WRONG_ACCOUNT);
  }

  return prisma.$transaction(async (tx) => {
    await lockOrganizationMemberships(tx, invite.organizationId);
    const removal = await tx.organizationMemberRemoval.findUnique({
      where: { organizationId_userId: { organizationId: invite.organizationId, userId: user.id } },
      select: { removedAt: true },
    });
    // Only a fresh invite, sent after the removal, can bring someone back.
    if (removal && invite.createdAt <= removal.removedAt) {
      throw new ForbiddenError("This invite is old. Ask an organization admin for a new invite.", "ORGANIZATION_REENTRY_REQUIRES_INVITE");
    }
    // Claim the invite first, so two people opening the same link cannot both use it.
    const claimed = await tx.organizationInvite.updateMany({
      where: { id: invite.id, acceptedAt: null, revokedAt: null },
      data: { acceptedAt: new Date(), acceptedById: user.id },
    });
    if (!claimed.count) throw new ConflictError("This invite has already been used.", ORGANIZATION_ERROR_CODES.INVITE_ACCEPTED);

    const existing = await tx.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: invite.organizationId, userId: user.id } },
    });
    const role: OrganizationRole = existing?.role === "ADMIN" ? "ADMIN" : invite.role;
    await tx.organizationMemberRemoval.deleteMany({ where: { organizationId: invite.organizationId, userId: user.id } });
    if (existing) await tx.organizationMember.update({ where: { id: existing.id }, data: { role } });
    else await tx.organizationMember.create({ data: { organizationId: invite.organizationId, userId: user.id, role } });
    return { organizationId: invite.organizationId, role };
  });
}
