import { prisma } from "../../db/prisma.js";
import type { AuthenticatedOrganization } from "../../types/auth.js";
import { availableEnrollmentCount } from "./allocation.js";
import { NotFoundError } from "../../utils/errors.js";

/** Published courses this organisation may enrol learners into right now. */
export async function listAllocatedCourses(org: AuthenticatedOrganization) {
  const now = new Date();
  const rows = await prisma.organizationCourse.findMany({
    where: {
      organizationId: org.id,
      isAllowed: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      course: { status: "PUBLISHED" },
    },
    include: {
      course: {
        select: {
          id: true,
          organizationId: true,
          visibility: true,
          slug: true,
          title: true,
          description: true,
          pricingType: true,
          priceCents: true,
          internalPricingType: true,
          internalPriceCents: true,
          currency: true,
          status: true,
          organizationFreeAccesses: { where: { organizationId: org.id }, select: { organizationId: true } },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return rows.map((row) => {
    const freeForOrganization = row.course.organizationFreeAccesses.length > 0;
    const usesMemberPrice = row.course.organizationId === org.id
      && row.course.visibility === "PUBLIC"
      && row.course.internalPricingType !== null;
    const pricingType = usesMemberPrice ? row.course.internalPricingType! : row.course.pricingType;
    const price = pricingType === "PAID"
      ? (usesMemberPrice ? row.course.internalPriceCents ?? row.course.priceCents : row.course.priceCents)
      : 0;
    return {
      course_id: row.course.id,
      course_slug: row.course.slug,
      title: row.course.title,
      description: row.course.description,
      price,
      currency: row.course.currency,
      pricing_type: pricingType,
      // Platform-admin grant: the organization sees this course at no charge and it
      // bypasses organization credits and contribution coupons when assigned via Pathment.
      free_for_organization: freeForOrganization,
      effective_price: freeForOrganization ? 0 : price,
      status: row.course.status,
      expires_at: row.expiresAt?.toISOString() ?? null,
      available_enrollment_count: availableEnrollmentCount(row),
    };
  });
}

/** Every allocation row for the organisation, including disabled and expired ones. */
export async function listAllocations(org: AuthenticatedOrganization) {
  const rows = await prisma.organizationCourse.findMany({
    where: { organizationId: org.id },
    include: {
      course: {
        select: {
          id: true,
          title: true,
          status: true,
          organizationFreeAccesses: { where: { organizationId: org.id }, select: { organizationId: true } },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return rows.map((row) => ({
    course_id: row.courseId,
    title: row.course.title,
    course_status: row.course.status,
    free_for_organization: row.course.organizationFreeAccesses.length > 0,
    is_allowed: row.isAllowed,
    max_enrollments: row.maxEnrollments,
    current_enrollments: row.currentEnrollments,
    available_enrollment_count: availableEnrollmentCount(row),
    expires_at: row.expiresAt?.toISOString() ?? null,
  }));
}

/**
 * A course's modules and chapters with their stable keys, so an organisation can plan which
 * modules a programme takes, and when, before anyone is enrolled. Only an allocated, published
 * course is described. Keys survive re-ordering and new modules; ids and positions do not.
 */
export async function getCourseOutline(org: AuthenticatedOrganization, courseId: string) {
  const allocation = await prisma.organizationCourse.findUnique({
    where: { organizationId_courseId: { organizationId: org.id, courseId } },
    select: { courseId: true },
  });
  const course = allocation
    ? await prisma.course.findFirst({
        where: { id: courseId, status: "PUBLISHED" },
        select: {
          id: true,
          slug: true,
          title: true,
          sequential: true,
          lockScope: true,
          modules: {
            where: { archivedAt: null },
            orderBy: { order: "asc" },
            select: {
              id: true,
              contentKey: true,
              title: true,
              order: true,
              chapters: {
                where: { archivedAt: null, publishedAt: { not: null } },
                orderBy: { order: "asc" },
                select: { id: true, contentKey: true, title: true, order: true, estimatedMinutes: true },
              },
            },
          },
        },
      })
    : null;
  if (!course) throw new NotFoundError("Course not found");

  return {
    course_id: course.id,
    course_slug: course.slug,
    title: course.title,
    sequential: course.sequential,
    // COURSE: each chapter waits for the one before it. MODULE: only inside its own module.
    lock_scope: course.lockScope,
    modules: course.modules.map((module) => ({
      id: module.id,
      key: module.contentKey,
      title: module.title,
      order: module.order,
      chapters: module.chapters.map((chapter) => ({
        id: chapter.id,
        key: chapter.contentKey,
        title: chapter.title,
        order: chapter.order,
        estimated_minutes: chapter.estimatedMinutes,
      })),
    })),
  };
}
