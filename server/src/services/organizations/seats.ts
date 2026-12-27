import type { SessionUser } from "../../types/auth.js";
import { prisma } from "../../db/prisma.js";
import { ConflictError, NotFoundError, UnprocessableError } from "../../utils/errors.js";
import { requireOrganizationAdmin } from "./members.js";
import { recordOrganizationEvent } from "./audit.js";
import type { Prisma } from "../../generated/prisma/index.js";

async function occupiedSeats(organizationId: string, courseId: string, db: Pick<Prisma.TransactionClient, "organizationSeatAssignment" | "teachingClassMember"> = prisma, excludeUserId?: string) {
  const [direct, classAssignments] = await Promise.all([
    db.organizationSeatAssignment.findMany({ where: { organizationId, courseId, userId: { not: null } }, select: { userId: true } }),
    db.organizationSeatAssignment.findMany({ where: { organizationId, courseId, classId: { not: null } }, select: { classId: true } }),
  ]);
  const classIds = classAssignments.map((row) => row.classId!).filter(Boolean);
  const classUsers = classIds.length ? await db.teachingClassMember.findMany({ where: { classId: { in: classIds } }, select: { userId: true } }) : [];
  const occupied = new Set([...direct.map((row) => row.userId!), ...classUsers.map((row) => row.userId)]);
  // A learner joining now is already on the class roster; they claim a seat, they do not take two.
  if (excludeUserId) occupied.delete(excludeUserId);
  return occupied.size;
}

/**
 * Locks the seat pool row until the transaction ends and returns the seat count read under that lock.
 * Reading the count before the transaction and writing it back would overwrite a seat purchase that
 * landed in between, so the count must come from this read. Returns null when no pool exists.
 */
async function lockSeatPool(tx: Prisma.TransactionClient, organizationId: string, courseId: string): Promise<number | null> {
  const rows = await tx.$queryRaw<{ seats: number }[]>`SELECT "seats" FROM "OrganizationSeatPool" WHERE "organizationId" = ${organizationId} AND "courseId" = ${courseId} FOR UPDATE`;
  return rows[0]?.seats ?? null;
}

async function requireAssignable(courseId: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { organizationId: true, orgAssignable: true } });
  if (course && !course.organizationId && !course.orgAssignable) throw new UnprocessableError("The platform has turned off seat assignment for this course.", "COURSE_NOT_ASSIGNABLE");
}

export async function assignMemberSeat(user: SessionUser, organizationId: string, courseId: string, userId: string) {
  await requireOrganizationAdmin(user, organizationId);
  await requireAssignable(courseId);
  const member = await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId, userId } }, select: { userId: true } });
  if (!member) throw new NotFoundError("That person is not in this organization.");
  const assignment = await prisma.$transaction(async (tx) => {
    // The locked read stops concurrent assignments from both taking the same last seat.
    const seats = await lockSeatPool(tx, organizationId, courseId);
    if (seats === null) throw new NotFoundError("No seats have been purchased for this course.");
    const exists = await tx.organizationSeatAssignment.findFirst({ where: { organizationId, courseId, userId } });
    if (exists) return exists;
    if (await occupiedSeats(organizationId, courseId, tx) >= seats) throw new ConflictError("No seats remain for this course.", "ORGANIZATION_SEATS_EXHAUSTED");
    return tx.organizationSeatAssignment.create({ data: { organizationId, courseId, userId, assignedById: user.id } });
  });
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "seat.assigned", summary: `Assigned a course seat to member ${userId}.`, metadata: { courseId, userId } });
  return assignment;
}

export async function assignClassSeat(user: SessionUser, organizationId: string, courseId: string, classId: string) {
  await requireOrganizationAdmin(user, organizationId);
  await requireAssignable(courseId);
  const classroom = await prisma.teachingClass.findFirst({ where: { id: classId, organizationId }, select: { id: true, courses: { where: { courseId }, select: { courseId: true } } } });
  if (!classroom) throw new NotFoundError("Class not found in this organization.");
  if (!classroom.courses.length) throw new UnprocessableError("Add this course to the class before assigning seats.");
  const assignment = await prisma.$transaction(async (tx) => {
    const seats = await lockSeatPool(tx, organizationId, courseId);
    if (seats === null) throw new NotFoundError("No seats have been purchased for this course.");
    const exists = await tx.organizationSeatAssignment.findFirst({ where: { organizationId, courseId, classId } });
    if (exists) return exists;
    const members = await tx.teachingClassMember.count({ where: { classId } });
    if (await occupiedSeats(organizationId, courseId, tx) + members > seats) throw new ConflictError("There are not enough remaining seats for this class roster.", "ORGANIZATION_SEATS_EXHAUSTED");
    return tx.organizationSeatAssignment.create({ data: { organizationId, courseId, classId, assignedById: user.id } });
  });
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "seat.assigned", summary: `Assigned course seats to class ${classId}.`, metadata: { courseId, classId } });
  return assignment;
}

/** Materialize an individual seat for a learner joining a class with a seat template. */
export async function reserveClassMemberSeats(userId: string, classId: string, transaction?: Prisma.TransactionClient) {
  const reserve = async (tx: Prisma.TransactionClient) => {
    const templates = (await tx.organizationSeatAssignment.findMany({ where: { classId }, select: { organizationId: true, courseId: true, assignedById: true } }))
      .sort((a, b) => a.organizationId.localeCompare(b.organizationId) || a.courseId.localeCompare(b.courseId));
    const pending: typeof templates = [];
    for (const template of templates) {
      // Same lock as the manual assignment, so two joins cannot take the last seat together.
      const seats = await lockSeatPool(tx, template.organizationId, template.courseId);
      if (seats === null) return false;
      const already = await tx.organizationSeatAssignment.findFirst({ where: { organizationId: template.organizationId, courseId: template.courseId, userId }, select: { id: true } });
      if (already) continue;
      if (await occupiedSeats(template.organizationId, template.courseId, tx, userId) >= seats) return false;
      pending.push(template);
    }
    for (const template of pending) await tx.organizationSeatAssignment.create({ data: { ...template, userId } });
    return true;
  };
  return transaction ? reserve(transaction) : prisma.$transaction(reserve);
}

export async function organizationSeatInventory(user: SessionUser, organizationId: string) {
  await requireOrganizationAdmin(user, organizationId);
  const pools = await prisma.organizationSeatPool.findMany({ where: { organizationId }, include: { course: { select: { id: true, title: true, orgAssignable: true, pricingType: true, priceCents: true, currency: true } } }, orderBy: { course: { title: "asc" } } });
  const freeAccess = new Set((await prisma.courseOrganizationAccess.findMany({ where: { organizationId, courseId: { in: pools.map((pool) => pool.courseId) } }, select: { courseId: true } })).map((row) => row.courseId));
  return Promise.all(pools.map(async (pool) => ({ course: { id: pool.course.id, title: pool.course.title, assignable: pool.course.orgAssignable, freeForOrganization: freeAccess.has(pool.courseId), pricingType: pool.course.pricingType, priceCents: pool.course.priceCents, currency: pool.course.currency }, purchased: pool.seats, assigned: await occupiedSeats(organizationId, pool.courseId), remaining: Math.max(0, pool.seats - await occupiedSeats(organizationId, pool.courseId)) })));
}
