import { randomBytes } from "node:crypto";
import type {
  AdminOrganizationDetail,
  AdminOrganizationsView,
  CreatedOrganization,
  IssuedCredential,
} from "../../shared/api/admin.js";
import { ADMIN_ERROR_CODES } from "../../shared/api/admin.js";
import { slugify } from "../../shared/lib/mdx-headings.js";
import { prisma } from "../../db/prisma.js";
import type { Prisma } from "../../generated/prisma/index.js";
import { NotFoundError, UnprocessableError } from "../../utils/errors.js";
import type { AllocationsBody, CreateOrganizationBody, ListOrganizationsQuery } from "../../validations/admin.js";
import { hashIntegrationSecret } from "../integrations/credential-hash.js";
import { CONFIRMED_ENROLLMENT_WHERE } from "../enrollment/lifecycle.js";
import { ADMIN_AUDIT_ACTIONS, recordAdminAction, type AdminActor } from "./audit.js";
import { pageInfo, resolvePaging } from "./paging.js";
import { lockOrganizationMemberships } from "../organizations/membership-state.js";

// Tenants that call /integrations/v1: their API credentials and which published
// courses they may enrol learners into (caps and expiry are enforced there).

export async function listOrganizations(filters: ListOrganizationsQuery = {}): Promise<AdminOrganizationsView> {
  const where: Prisma.OrganizationWhereInput = filters.query
    ? {
        OR: [
          { name: { contains: filters.query, mode: "insensitive" as const } },
          { slug: { contains: filters.query, mode: "insensitive" as const } },
        ],
      }
    : {};

  const total = await prisma.organization.count({ where });
  const paging = resolvePaging(filters, total);

  const organizations = await prisma.organization.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: paging.skip,
    take: paging.take,
    include: {
      _count: {
        select: {
          courseAllocations: true,
          enrollments: { where: CONFIRMED_ENROLLMENT_WHERE },
        },
      },
      apiCredentials: { where: { active: true }, take: 1, select: { accessKey: true } },
    },
  });

  return {
    organizations: organizations.map((org) => ({
      id: org.id,
      slug: org.slug,
      name: org.name,
      type: org.type,
      accessKey: org.apiCredentials[0]?.accessKey ?? null,
      allocationCount: org._count.courseAllocations,
      enrollmentCount: org._count.enrollments,
    })),
    page: pageInfo(paging),
  };
}

/** Creates the tenant with its first credential pair. The secret is returned once and never stored. */
export async function createOrganization(actor: AdminActor, input: CreateOrganizationBody): Promise<CreatedOrganization> {
  const mentor = await prisma.user.findFirst({ where: { email: { equals: input.mentorEmail.trim().toLowerCase(), mode: "insensitive" } }, select: { id: true, email: true } });
  if (!mentor) throw new UnprocessableError("The first mentor must already have an Edorax account.", "ORGANIZATION_MENTOR_NOT_FOUND");
  const baseSlug = slugify(input.slug || input.name) || "org";
  let slug = baseSlug;
  for (let n = 2; ; n += 1) {
    const taken = await prisma.organization.findUnique({ where: { slug }, select: { id: true } });
    if (!taken) break;
    slug = `${baseSlug}-${n}`;
  }

  const organization = await prisma.organization.create({
    data: { name: input.name, slug, type: input.type, members: { create: { userId: mentor.id, role: "MENTOR" } } },
    select: { id: true, slug: true, name: true },
  });
  const credential = await issueCredential(organization.id);
  await recordAdminAction(prisma, {
    actor,
    action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_CREATE,
    targetType: "Organization",
    targetId: organization.id,
    summary: `Created organization ${organization.name} (${organization.slug}) and assigned ${mentor.email} as its first mentor`,
  });
  return { organization, credential };
}

export async function addOrganizationAdmin(actor: AdminActor, orgId: string, email: string) {
  const [organization, target] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } }),
    prisma.user.findFirst({ where: { email: { equals: email.trim().toLowerCase(), mode: "insensitive" } }, select: { id: true, email: true } }),
  ]);
  if (!organization) throw new NotFoundError("Organization not found");
  if (!target) throw new UnprocessableError("That email does not belong to an existing Edorax account.", "ORGANIZATION_USER_NOT_FOUND");
  await prisma.$transaction(async (tx) => {
    await lockOrganizationMemberships(tx, orgId);
    await tx.organizationMemberRemoval.deleteMany({ where: { organizationId: orgId, userId: target.id } });
    await tx.organizationMember.upsert({
      where: { organizationId_userId: { organizationId: orgId, userId: target.id } },
      create: { organizationId: orgId, userId: target.id, role: "ADMIN" },
      update: { role: "ADMIN" },
    });
    await recordAdminAction(tx, {
      actor, action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_ADMIN_ASSIGN, targetType: "Organization", targetId: orgId,
      summary: `Assigned ${target.email} as an admin of ${organization.name}`,
    });
    await tx.organizationAuditEvent.create({ data: { organizationId: orgId, actorId: actor.id, action: "role.assigned", summary: `Platform admin assigned ${target.email} as an organization admin.`, metadata: { userId: target.id, role: "ADMIN" } } });
  });
  return { organizationId: orgId, userId: target.id, email: target.email, role: "ADMIN" as const };
}

/**
 * Switch an organization between Education (sells to its own students and the public) and Company (internal
 * training only). Moving to Company closes the public side: its courses become internal only. That is refused
 * while the organization still has course earnings waiting to be paid out, because it would no longer have a wallet.
 */
export async function setOrganizationType(actor: AdminActor, orgId: string, type: "COMPANY" | "EDUCATION") {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, type: true } });
  if (!org) throw new NotFoundError("Organization not found");
  if (org.type === type) return { type, closedPublicCourses: 0 };
  let closedPublicCourses = 0;
  if (type === "COMPANY") {
    const unpaid = await prisma.payment.count({ where: { status: "SUCCEEDED", instructorShareCents: { gt: 0 }, instructorPayoutStatus: "PENDING", enrollment: { course: { organizationId: orgId } } } });
    if (unpaid > 0) throw new UnprocessableError("This organization still has course earnings waiting to be paid out. Pay them out before switching it to a company workspace.", "ORGANIZATION_HAS_EARNINGS");
    const closed = await prisma.course.updateMany({ where: { organizationId: orgId, visibility: "PUBLIC" }, data: { visibility: "ORGANIZATION", internalPricingType: null, internalPriceCents: null } });
    closedPublicCourses = closed.count;
  }
  await prisma.organization.update({ where: { id: orgId }, data: { type } });
  const label = type === "COMPANY" ? "Company (internal training)" : "Education";
  await recordAdminAction(prisma, { actor, action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_TYPE_CHANGE, targetType: "Organization", targetId: orgId, summary: `Changed ${org.name} to ${label}` });
  await prisma.organizationAuditEvent.create({ data: { organizationId: orgId, actorId: actor.id, action: "type.changed", summary: `Platform admin changed the organization to ${label}.`, metadata: { type, closedPublicCourses } } });
  return { type, closedPublicCourses };
}

export async function updateOrganizationMemberRole(
  actor: AdminActor,
  orgId: string,
  userId: string,
  role: "ADMIN" | "LEARNER" | "MENTOR",
  moveCoursesToOrganization = false,
) {
  const member = await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId: orgId, userId } }, include: { user: { select: { email: true } }, organization: { select: { name: true } } } });
  if (!member) throw new NotFoundError("Organization member not found");
  if (member.role === "ADMIN" && role !== "ADMIN") {
    const admins = await prisma.organizationMember.count({ where: { organizationId: orgId, role: "ADMIN" } });
    if (admins <= 1) throw new UnprocessableError("Assign another organization admin before changing the last admin.", "LAST_ORGANIZATION_ADMIN");
  }
  if (moveCoursesToOrganization && role !== "MENTOR") {
    throw new UnprocessableError("Only an organization mentor can have courses moved into the organization.", "ORGANIZATION_MENTOR_REQUIRED");
  }
  await prisma.$transaction(async (tx) => {
    if (moveCoursesToOrganization) {
      const unpaid = await tx.payment.count({
        where: {
          status: "SUCCEEDED",
          instructorShareCents: { gt: 0 },
          instructorPayoutStatus: "PENDING",
          enrollment: { course: { mentorId: userId, organizationId: null } },
        },
      });
      if (unpaid > 0) {
        throw new UnprocessableError("This instructor has course earnings waiting to be paid out. Pay them out before moving their courses into the organization.", "COURSE_TRANSFER_BLOCKED");
      }
    }

    await tx.organizationMember.update({ where: { id: member.id }, data: { role } });
    let movedCourseCount = 0;
    if (moveCoursesToOrganization) {
      const transferred = await tx.course.updateMany({
        where: { mentorId: userId, organizationId: null },
        data: { organizationId: orgId, visibility: "ORGANIZATION" },
      });
      movedCourseCount = transferred.count;
      if (movedCourseCount > 0) {
        await tx.organizationAuditEvent.create({
          data: {
            organizationId: orgId,
            actorId: actor.id,
            action: "courses.moved-to-organization",
            summary: `${movedCourseCount} existing mentor course${movedCourseCount === 1 ? "" : "s"} added to the organization.`,
            metadata: { userId, courseCount: movedCourseCount },
          },
        });
      }
    }
    await recordAdminAction(tx, {
      actor,
      action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_ADMIN_ASSIGN,
      targetType: "Organization",
      targetId: orgId,
      summary: `Changed ${member.user.email} role to ${role} in ${member.organization.name}`,
      metadata: moveCoursesToOrganization ? { userId, role, movedCourseCount } : { userId, role },
    });
    await tx.organizationAuditEvent.create({
      data: {
        organizationId: orgId,
        actorId: actor.id,
        action: "role.changed",
        summary: `Platform admin changed ${member.user.email} role to ${role}.`,
        metadata: { userId, role },
      },
    });
  });
}

export async function removeOrganizationMember(actor: AdminActor, orgId: string, userId: string) {
  await prisma.$transaction(async (tx) => {
    await lockOrganizationMemberships(tx, orgId);
    const member = await tx.organizationMember.findUnique({ where: { organizationId_userId: { organizationId: orgId, userId } }, include: { user: { select: { email: true } }, organization: { select: { name: true } } } });
    if (!member) throw new NotFoundError("Organization member not found");
    if (member.role === "ADMIN" && await tx.organizationMember.count({ where: { organizationId: orgId, role: "ADMIN", userId: { not: userId } } }) === 0) {
      throw new UnprocessableError("Assign another organization admin before removing the last admin.", "LAST_ORGANIZATION_ADMIN");
    }
    await tx.organizationMemberRemoval.upsert({
      where: { organizationId_userId: { organizationId: orgId, userId } },
      create: { organizationId: orgId, userId, removedById: actor.id },
      update: { removedById: actor.id, removedAt: new Date() },
    });
    await tx.teachingClassMember.deleteMany({ where: { userId, class: { organizationId: orgId } } });
    await tx.organizationSeatAssignment.deleteMany({ where: { organizationId: orgId, userId, classId: null } });
    await tx.organizationMember.delete({ where: { id: member.id } });
    await recordAdminAction(tx, { actor, action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_ADMIN_ASSIGN, targetType: "Organization", targetId: orgId, summary: `Removed ${member.user.email} from ${member.organization.name}` });
    await tx.organizationAuditEvent.create({ data: { organizationId: orgId, actorId: actor.id, action: "member.removed", summary: `Platform admin removed ${member.user.email} from the organization.`, metadata: { userId } } });
  });
}

async function requireOrganization(orgId: string) {
  const organization = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
  if (!organization) throw new NotFoundError("Organization not found");
  return organization;
}

/** Upper bound on the allocation picker's catalog read (see the page for why it is not paged). */
const PUBLISHED_COURSES_CAP = 500;

export async function getOrganization(orgId: string): Promise<AdminOrganizationDetail> {
  const [org, creditTransactions, publishedCourses] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      include: {
        apiCredentials: { orderBy: { createdAt: "desc" } },
        members: { orderBy: { createdAt: "asc" }, include: { user: { select: { email: true, name: true } } } },
        courseAllocations: {
          orderBy: { updatedAt: "desc" },
          include: {
            course: {
              select: {
                id: true,
                title: true,
                slug: true,
                status: true,
                organizationId: true,
                organization: { select: { name: true } },
                mentor: { select: { role: true } },
                organizationFreeAccesses: { where: { organizationId: orgId }, select: { organizationId: true } },
              },
            },
          },
        },
        courseRequests: { where: { status: "PENDING" }, include: { course: { select: { title: true, slug: true } } } },
        _count: { select: { enrollments: { where: CONFIRMED_ENROLLMENT_WHERE } } },
      },
    }),
    prisma.organizationCreditTransaction.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { enrollment: { select: { course: { select: { title: true } } } } },
    }),
    // One extra row tells us whether the cap was hit.
    prisma.course.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { title: "asc" },
      take: PUBLISHED_COURSES_CAP + 1,
      select: { id: true, title: true, slug: true, organizationId: true, organization: { select: { name: true } }, mentor: { select: { role: true } } },
    }),
  ]);
  if (!org) throw new NotFoundError("Organization not found");

  const mentorIds = org.members.filter((member) => member.role === "MENTOR").map((member) => member.userId);
  const transferableCourses = mentorIds.length ? await prisma.course.findMany({
    where: { mentorId: { in: mentorIds }, organizationId: null },
    orderBy: { title: "asc" },
    select: { id: true, slug: true, title: true, mentorId: true, mentor: { select: { email: true } } },
  }) : [];

  const truncated = publishedCourses.length > PUBLISHED_COURSES_CAP;

  const { listCouponPools } = await import("../coupons/pools.js");
  const couponPools = await listCouponPools(org.id);

  return {
    members: org.members.map((member) => ({ userId: member.userId, email: member.user.email, name: member.user.name, role: member.role })),
    organization: {
      id: org.id,
      slug: org.slug,
      name: org.name,
      type: org.type,
      enrollmentCount: org._count.enrollments,
      creditBalance: org.creditBalance,
    },
    creditTransactions: creditTransactions.map((transaction) => ({
      id: transaction.id,
      amountCredits: transaction.amountCredits,
      status: transaction.status,
      createdAt: transaction.createdAt.toISOString(),
      committedAt: transaction.committedAt?.toISOString() ?? null,
      releasedAt: transaction.releasedAt?.toISOString() ?? null,
      enrollmentId: transaction.enrollmentId,
      courseTitle: transaction.enrollment.course.title,
    })),
    credentials: org.apiCredentials.map((cred) => ({
      id: cred.id,
      accessKey: cred.accessKey,
      label: cred.label,
      active: cred.active,
      lastUsedAt: cred.lastUsedAt?.toISOString() ?? null,
    })),
    allocations: org.courseAllocations.map(({ course: { organizationFreeAccesses, organizationId, organization, mentor, ...course }, ...row }) => ({
      id: row.id,
      course: { ...course, sourceLabel: organizationId ? `Organization course · ${organization?.name ?? "Organization"}` : mentor.role === "ADMIN" ? "Edorax internal" : "Individual mentor" },
      // Platform-admin grant: the course is free for this org's Pathment assignments.
      freeForOrganization: organizationFreeAccesses.length > 0,
      isAllowed: row.isAllowed,
      maxEnrollments: row.maxEnrollments,
      currentEnrollments: row.currentEnrollments,
      leaderboardEnabled: row.leaderboardEnabled,
      expiresAt: row.expiresAt?.toISOString() ?? null,
    })),
    couponPools,
    pendingRequests: org.courseRequests.map((r) => ({ id: r.id, courseId: r.courseId, courseTitle: r.course.title, courseSlug: r.course.slug })),
    publishedCourses: publishedCourses.slice(0, PUBLISHED_COURSES_CAP).map(({ organizationId, organization, mentor, ...course }) => ({ ...course, sourceLabel: organizationId ? `Organization course · ${organization?.name ?? "Organization"}` : mentor.role === "ADMIN" ? "Edorax internal" : "Individual mentor" })),
    transferableCourses: transferableCourses.map((course) => ({ id: course.id, slug: course.slug, title: course.title, instructorId: course.mentorId, instructorEmail: course.mentor.email })),
    publishedCoursesTruncated: truncated,
  };
}

export async function transferCourseToOrganization(actor: AdminActor, orgId: string, courseId: string) {
  return transferCoursesToOrganization(actor, orgId, [courseId]);
}

export async function transferCoursesToOrganization(actor: AdminActor, orgId: string, courseIds: string[]) {
  const organization = await requireOrganization(orgId);
  await prisma.$transaction(async (tx) => {
    const courses = await tx.course.findMany({ where: { id: { in: courseIds }, organizationId: null }, select: { id: true, title: true, mentorId: true } });
    if (courses.length !== courseIds.length) throw new UnprocessableError("One or more selected courses are no longer available to transfer. Refresh the page and try again.", "COURSE_TRANSFER_CONFLICT");
    const instructorIds = [...new Set(courses.map((course) => course.mentorId))];
    const mentors = await tx.organizationMember.findMany({ where: { organizationId: orgId, userId: { in: instructorIds }, role: "MENTOR" }, select: { userId: true } });
    if (mentors.length !== instructorIds.length) throw new UnprocessableError("Each selected instructor must be an organization mentor before their courses can be transferred.", "ORGANIZATION_MENTOR_REQUIRED");
    const unpaid = await tx.payment.count({ where: { status: "SUCCEEDED", instructorShareCents: { gt: 0 }, instructorPayoutStatus: "PENDING", enrollment: { courseId: { in: courseIds } } } });
    if (unpaid > 0) throw new UnprocessableError("At least one selected course has instructor earnings waiting to be paid out. No courses were transferred.", "COURSE_TRANSFER_BLOCKED");
    const moved = await tx.course.updateMany({ where: { id: { in: courseIds }, mentorId: { in: instructorIds }, organizationId: null }, data: { organizationId: orgId, visibility: "ORGANIZATION" } });
    if (moved.count !== courseIds.length) throw new UnprocessableError("Course ownership changed during transfer. No courses were transferred; refresh the page and try again.", "COURSE_TRANSFER_CONFLICT");
    await tx.organizationAuditEvent.create({ data: { organizationId: orgId, actorId: actor.id, action: "courses.moved-to-organization", summary: `Platform admin moved ${courses.length} instructor course${courses.length === 1 ? "" : "s"} into the organization.`, metadata: { courseIds, instructorIds } } });
    await recordAdminAction(tx, { actor, action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_ADMIN_ASSIGN, targetType: "Organization", targetId: orgId, summary: `Moved ${courses.length} instructor course${courses.length === 1 ? "" : "s"} into ${organization.name}`, metadata: { courseIds, instructorIds } });
  });
  return { transferredCount: courseIds.length, organizationId: orgId };
}

/** Deactivates every live credential and issues a fresh pair. */
export async function rotateCredential(actor: AdminActor, orgId: string): Promise<IssuedCredential> {
  const organization = await requireOrganization(orgId);
  await prisma.organizationApiCredential.updateMany({ where: { organizationId: orgId, active: true }, data: { active: false } });
  const credential = await issueCredential(orgId);
  await recordAdminAction(prisma, {
    actor,
    action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_ROTATE_CREDENTIAL,
    targetType: "Organization",
    targetId: orgId,
    summary: `Rotated API credentials for ${organization.name}`,
    metadata: { accessKey: credential.accessKey },
  });
  return credential;
}

async function issueCredential(organizationId: string): Promise<IssuedCredential> {
  const accessKey = `org_live_${randomBytes(12).toString("hex")}`;
  const secret = randomBytes(24).toString("base64url");
  await prisma.organizationApiCredential.create({
    data: { organizationId, accessKey, secretHash: hashIntegrationSecret(secret), label: "default" },
  });
  return { accessKey, secret };
}

/** `<input type="date">` value → end-of-nothing Date; rejects garbage with a stable code. */
export function parseExpiresAt(raw: string | undefined): Date | null {
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw new UnprocessableError("Invalid expiry date.", ADMIN_ERROR_CODES.INVALID_EXPIRY);
  return date;
}

/**
 * Adds or updates allocations for several published courses at once and
 * approves any pending request for the same (organisation, course) pair.
 */
export async function upsertAllocations(actor: AdminActor, orgId: string, input: AllocationsBody): Promise<void> {
  const organization = await requireOrganization(orgId);
  const courseIds = [...new Set(input.courses.map((row) => row.courseId))];
  const removeCourseIds = [...new Set(input.removeCourseIds)];
  const overlap = courseIds.filter((courseId) => removeCourseIds.includes(courseId));
  if (overlap.length > 0) {
    throw new UnprocessableError("A course cannot be assigned and removed in the same update.", "INVALID_ALLOCATION_UPDATE");
  }
  const published = await prisma.course.count({ where: { id: { in: courseIds }, status: "PUBLISHED" } });
  if (published !== courseIds.length) {
    throw new UnprocessableError("One or more selected courses are missing or not published.", ADMIN_ERROR_CODES.COURSE_NOT_PUBLISHED);
  }
  const rows = input.courses.map((row) => ({ ...row, expiresAt: parseExpiresAt(row.expiresAt) }));

  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      await upsertAllocation(tx, { organizationId: orgId, courseId: row.courseId, maxEnrollments: row.maxEnrollments, isAllowed: input.isAllowed, expiresAt: row.expiresAt });
      await approvePendingRequestsFor(tx, orgId, row.courseId, actor.id);
    }
    if (removeCourseIds.length > 0) {
      const activeAllocations = await tx.organizationCourse.findMany({
        where: { organizationId: orgId, courseId: { in: removeCourseIds }, currentEnrollments: { gt: 0 } },
        select: { course: { select: { title: true } }, currentEnrollments: true },
      });
      if (activeAllocations.length > 0) {
        throw new UnprocessableError(
          "Courses with active enrollments cannot be removed.",
          "ACTIVE_ENROLLMENTS",
          activeAllocations.map((row) => `${row.course.title} has ${row.currentEnrollments} active enrollment${row.currentEnrollments === 1 ? "" : "s"}.`)
        );
      }
      await tx.organizationCourse.deleteMany({ where: { organizationId: orgId, courseId: { in: removeCourseIds } } });
    }
    await recordAdminAction(tx, {
      actor,
      action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_ALLOCATE,
      targetType: "Organization",
      targetId: orgId,
      summary: `Updated ${rows.length} course${rows.length === 1 ? "" : "s"} for ${organization.name}`,
      metadata: { courseIds, removedCourseIds: removeCourseIds, isAllowed: input.isAllowed ?? null },
    });
  });
}

export type AllocationInput = {
  organizationId: string;
  courseId: string;
  maxEnrollments: number;
  isAllowed?: boolean;
  expiresAt: Date | null;
};

export function upsertAllocation(tx: Prisma.TransactionClient, input: AllocationInput) {
  const { organizationId, courseId, isAllowed, ...fields } = input;
  return tx.organizationCourse.upsert({
    where: { organizationId_courseId: { organizationId, courseId } },
    create: { organizationId, courseId, ...fields, isAllowed: isAllowed ?? true },
    update: { ...fields, ...(isAllowed === undefined ? {} : { isAllowed }) },
  });
}

export function approvePendingRequestsFor(tx: Prisma.TransactionClient, organizationId: string, courseId: string, reviewedById: string) {
  return tx.organizationCourseRequest.updateMany({
    where: { organizationId, courseId, status: "PENDING" },
    data: { status: "APPROVED", reviewedAt: new Date(), reviewedById },
  });
}

/**
 * Switches integration enrollments on or off for ONE allocation.
 *
 * `isAllowed` is the flag `/integrations/v1/courses` filters on, so an
 * allocation with it off is invisible to the organisation's integration even
 * though the catalog shows it in place with seats and no expiry. Until this
 * existed the flag could only be set by the bulk form's single checkbox, which
 * applies to every selected course at once — so one save with it unticked left
 * a whole catalog unassignable, with no way back but re-selecting everything.
 *
 * Audited like a bulk allocation change, because it grants or withdraws access.
 */
export async function setAllocationAllowed(
  actor: AdminActor,
  orgId: string,
  courseId: string,
  isAllowed: boolean
): Promise<void> {
  const allocation = await prisma.organizationCourse.findUnique({
    where: { organizationId_courseId: { organizationId: orgId, courseId } },
    select: { organization: { select: { name: true } }, course: { select: { title: true } } },
  });
  if (!allocation) throw new NotFoundError("Allocation not found");

  await prisma.$transaction(async (tx) => {
    await tx.organizationCourse.update({
      where: { organizationId_courseId: { organizationId: orgId, courseId } },
      data: { isAllowed },
    });
    await recordAdminAction(tx, {
      actor,
      action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_ALLOCATE,
      targetType: "Organization",
      targetId: orgId,
      summary: `${isAllowed ? "Enabled" : "Disabled"} integration enrollments for ${allocation.course.title} at ${allocation.organization.name}`,
      metadata: { courseIds: [courseId], isAllowed },
    });
  });
}

/** Lets (or stops) this organization's learners joining the course's weekly leaderboards. */
export async function setAllocationLeaderboard(orgId: string, courseId: string, enabled: boolean): Promise<void> {
  const { count } = await prisma.organizationCourse.updateMany({
    where: { organizationId: orgId, courseId },
    data: { leaderboardEnabled: enabled },
  });
  if (count === 0) throw new NotFoundError("Allocation not found");
}

export async function grantOrganizationCreditsAdmin(
  orgId: string,
  actor: AdminActor,
  amountCredits: number,
  reason?: string
): Promise<{ id: string; creditBalance: number }> {
  return prisma.$transaction(async (tx) => {
    const org = await tx.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, creditBalance: true },
    });
    if (!org) throw new NotFoundError("Organization not found.");
    const updated = await tx.organization.update({
      where: { id: orgId },
      data: { creditBalance: { increment: amountCredits } },
      select: { id: true, creditBalance: true },
    });
    await recordAdminAction(tx, {
      actor,
      action: ADMIN_AUDIT_ACTIONS.ORGANIZATION_GRANT_CREDITS,
      targetType: "Organization",
      targetId: org.id,
      summary: `Granted ${amountCredits} credits ($${(amountCredits / 100).toFixed(2)}) to ${org.name}.${reason ? ` Reason: ${reason}` : ""}`,
    });
    return updated;
  });
}
