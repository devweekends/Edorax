import type { PrismaClient } from "../../../generated/prisma/index.js";
import {
  assertOrganizationCourseAccess,
  assertOrganizationCourseAllocation,
  consumeEnrollmentSlot,
} from "../allocation.js";
import { pathmentAssignmentId } from "./enrollment-idempotency.js";
import type { EnrollmentLifecycle } from "../../../generated/prisma/index.js";
import { assignmentForNewEnrollment } from "../../courses/variant-assignment.js";
import {
  pathmentEnrollmentPatch,
  shouldAttachPathmentOrg,
} from "./attach-org-enrollment.js";
import { cancelIssuedCouponUsage, issueCouponForEnrollment, redeemCouponUsage } from "../../coupons/issue.js";
import { paymentFromBreakdown } from "../../financials/calculator.js";
import { settleAssignment } from "../../financials/settlement.js";
import { releaseOrganizationCredits, reserveOrganizationCredits } from "../../organizations/credits.js";

export type PathmentEnrollmentInput = {
  organizationId: string;
  courseId: string;
  studentEmail: string;
  mentorId?: string | null;
  externalAssignmentId?: string | null;
};

export class PathmentEnrollmentError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "PathmentEnrollmentError";
    this.status = status;
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function createPathmentEnrollment(
  db: PrismaClient,
  input: PathmentEnrollmentInput
) {
  const email = normalizeEmail(input.studentEmail);
  if (!email.includes("@")) {
    throw new PathmentEnrollmentError(400, "Invalid student_email");
  }

  const assignmentId = pathmentAssignmentId({
    organizationId: input.organizationId,
    courseId: input.courseId,
    studentEmail: email,
    mentorId: input.mentorId,
    externalAssignmentId: input.externalAssignmentId,
  });

  const existing = await db.enrollment.findFirst({
    where: {
      organizationId: input.organizationId,
      source: "PATHMENT",
      externalAssignmentId: assignmentId,
    },
    include: { learnerProfile: true, course: true },
  });
  const droppedExisting = existing && isDroppedEnrollment(existing) ? existing : null;
  if (existing && !droppedExisting) {
    return { enrollment: existing, created: false as const };
  }

  const course = await db.course.findUnique({
    where: { id: input.courseId },
    include: { organizationFreeAccesses: { where: { organizationId: input.organizationId }, select: { organizationId: true } } },
  });
  if (!course || course.status !== "PUBLISHED") {
    throw new PathmentEnrollmentError(404, "Course not found or not published");
  }
  const price = pathmentPriceForOrganization(course, input.organizationId);

  const allocation = await db.organizationCourse.findUnique({
    where: {
      organizationId_courseId: {
        organizationId: input.organizationId,
        courseId: input.courseId,
      },
    },
  });
  // Seats are checked only where one is taken (a new or re-activated enrollment, both re-check
  // inside their transaction). Reusing a learner's existing enrollment takes none, so a full
  // allocation must not refuse it.
  assertOrganizationCourseAccess(allocation);

  const linkedUser = await db.user.findUnique({ where: { email } });
  if (droppedExisting) {
    const enrollment = await reactivateDroppedPathmentEnrollment(db, droppedExisting, course, input, assignmentId, email, linkedUser?.id ?? null);
    return { enrollment, created: true as const };
  }
  if (linkedUser) {
    const byUser = await db.enrollment.findUnique({
      where: { courseId_userId: { courseId: input.courseId, userId: linkedUser.id } },
    });
    if (byUser) {
      if (!shouldAttachPathmentOrg(byUser.organizationId, input.organizationId)) {
        throw new PathmentEnrollmentError(
          409,
          "Learner is enrolled through a different organization"
        );
      }
      if (isDroppedEnrollment(byUser)) {
        const enrollment = await reactivateDroppedPathmentEnrollment(db, byUser, course, input, assignmentId, email, linkedUser.id);
        return { enrollment, created: true as const };
      }
      if (
        !byUser.organizationId ||
        !byUser.externalAssignmentId ||
        byUser.externalAssignmentId !== assignmentId
      ) {
        const updated = await db.$transaction(async (tx) => {
          let row = await tx.enrollment.update({
            where: { id: byUser.id },
            data: pathmentEnrollmentPatch({ organizationId: input.organizationId, mentorId: input.mentorId, assignmentId }),
            include: { course: true, learnerProfile: true },
          });
          if (row.lifecycle === "PAYMENT_REQUIRED" || row.lifecycle === "PENDING_ACCOUNT") {
            const organizationListed = course.organizationFreeAccesses.length > 0;
            const settlement = settleAssignment({
              pricingType: price.pricingType,
              channel: "pathment",
              organizationListed,
              originalAmountCents: price.priceCents,
              instructorPayoutPercent: course.instructorPayoutPercent,
            });
            if (settlement.priority.fundingSource === "organization_free" || settlement.priority.fundingSource === "free") {
              await cancelIssuedCouponUsage(tx, row.id);
              await releaseOrganizationCredits(tx, row.id);
              row = await tx.enrollment.update({
                where: { id: row.id },
                data: { lifecycle: "ACTIVE", status: "IN_PROGRESS", startedAt: row.startedAt ?? new Date() },
                include: { course: true, learnerProfile: true },
              });
              await tx.payment.upsert({
                where: { enrollmentId: row.id },
                create: { enrollmentId: row.id, currency: course.currency, ...settlement.payment },
                update: settlement.payment,
              });
            } else {
              const coupon = await issueCouponForEnrollment(tx, {
                organizationId: input.organizationId, courseId: input.courseId, enrollmentId: row.id,
                userId: linkedUser.id, learnerEmail: email, assignedById: input.mentorId?.trim() || null,
              });
              const priced = settleAssignment({
                pricingType: price.pricingType,
                channel: "pathment",
                organizationListed: false,
                originalAmountCents: price.priceCents,
                instructorPayoutPercent: course.instructorPayoutPercent,
                organizationContributionPercent: coupon?.percentOff,
              });
              if (coupon && priced.grantsAccess) {
                await reserveOrganizationCredits(tx, {
                  organizationId: input.organizationId,
                  enrollmentId: row.id,
                  amountCredits: priced.financials.organizationContributionCents,
                });
                await tx.organizationCreditTransaction.updateMany({
                  where: { enrollmentId: row.id, status: "RESERVED" },
                  data: { status: "COMMITTED", committedAt: new Date() },
                });
                row = await tx.enrollment.update({ where: { id: row.id }, data: { lifecycle: "ACTIVE", status: "IN_PROGRESS", startedAt: new Date() }, include: { course: true, learnerProfile: true } });
                await tx.payment.upsert({
                  where: { enrollmentId: row.id },
                  create: { enrollmentId: row.id, currency: course.currency, ...priced.payment },
                  update: priced.payment,
                });
                await redeemCouponUsage(tx, row.id);
              } else if (coupon) {
                await tx.payment.upsert({
                  where: { enrollmentId: row.id },
                  create: { enrollmentId: row.id, currency: course.currency, ...priced.payment },
                  update: priced.payment,
                });
                await reserveOrganizationCredits(tx, {
                  organizationId: input.organizationId,
                  enrollmentId: row.id,
                  amountCredits: priced.financials.organizationContributionCents,
                });
              }
            }
          }
          return row;
        });
        return { enrollment: updated, created: false as const };
      }
      return { enrollment: byUser, created: false as const };
    }
  }

  // A learner with no account yet holds the seat through their learner profile. A second
  // assignment of the same course (a programme that spreads one course over several weeks)
  // shares that seat and its progress, instead of tripping the one-enrollment-per-learner rule.
  const profile = await db.learnerProfile.findUnique({ where: { email }, select: { id: true } });
  const byProfile = profile
    ? await db.enrollment.findUnique({
        where: { courseId_learnerProfileId: { courseId: input.courseId, learnerProfileId: profile.id } },
      })
    : null;
  if (byProfile) {
    if (!shouldAttachPathmentOrg(byProfile.organizationId, input.organizationId)) {
      throw new PathmentEnrollmentError(409, "Learner is enrolled through a different organization");
    }
    if (isDroppedEnrollment(byProfile)) {
      const enrollment = await reactivateDroppedPathmentEnrollment(db, byProfile, course, input, assignmentId, email, linkedUser?.id ?? null);
      return { enrollment, created: true as const };
    }
    if (!byProfile.organizationId) {
      const attached = await db.enrollment.update({
        where: { id: byProfile.id },
        data: pathmentEnrollmentPatch({ organizationId: input.organizationId, mentorId: input.mentorId, assignmentId }),
      });
      return { enrollment: attached, created: false as const };
    }
    return { enrollment: byProfile, created: false as const };
  }

  return db.$transaction(async (tx) => {
    const freshAllocation = await tx.organizationCourse.findUnique({
      where: {
        organizationId_courseId: {
          organizationId: input.organizationId,
          courseId: input.courseId,
        },
      },
    });
    assertOrganizationCourseAllocation(freshAllocation!);
    await consumeEnrollmentSlot(tx, freshAllocation!.id);

    const learnerProfile = await tx.learnerProfile.upsert({
      where: { email },
      create: { email, userId: linkedUser?.id ?? null, linkedAt: linkedUser ? new Date() : null },
      update: linkedUser
        ? { userId: linkedUser.id, linkedAt: new Date() }
        : {},
    });

    const organizationListed = course.organizationFreeAccesses.length > 0;
    const preview = settleAssignment({
      pricingType: price.pricingType,
      channel: "pathment",
      organizationListed,
      originalAmountCents: price.priceCents,
      instructorPayoutPercent: course.instructorPayoutPercent,
    });
    const lifecycle: EnrollmentLifecycle = linkedUser
      ? (preview.grantsAccess ? "ACTIVE" : "PAYMENT_REQUIRED")
      : "PENDING_ACCOUNT";
    const assignment = await assignmentForNewEnrollment(tx, course.id);

    const enrollment = await tx.enrollment.create({
      data: {
        ...assignment,
        courseId: course.id,
        userId: linkedUser?.id ?? null,
        learnerProfileId: learnerProfile.id,
        organizationId: input.organizationId,
        lifecycle,
        source: "PATHMENT",
        externalMentorId: input.mentorId?.trim() || null,
        externalAssignmentId: assignmentId,
        status: lifecycle === "ACTIVE" ? "IN_PROGRESS" : "ASSIGNED",
      },
      include: { course: true, learnerProfile: true },
    });

    if (preview.priority.fundingSource === "free" || preview.priority.fundingSource === "organization_free") {
      await tx.payment.create({
        data: { enrollmentId: enrollment.id, currency: course.currency, ...preview.payment },
      });
      return { enrollment, created: true as const };
    }

    const coupon = preview.priority.skipOrganizationCoupon ? null : await issueCouponForEnrollment(tx, {
      organizationId: input.organizationId,
      courseId: course.id,
      enrollmentId: enrollment.id,
      userId: linkedUser?.id ?? null,
      learnerEmail: email,
      assignedById: input.mentorId?.trim() || null,
    });
    const priced = settleAssignment({
      pricingType: price.pricingType,
      channel: "pathment",
      organizationListed: false,
      originalAmountCents: price.priceCents,
      instructorPayoutPercent: course.instructorPayoutPercent,
      organizationContributionPercent: coupon?.percentOff,
    });

    if (coupon && priced.grantsAccess && linkedUser) {
      await reserveOrganizationCredits(tx, {
        organizationId: input.organizationId,
        enrollmentId: enrollment.id,
        amountCredits: priced.financials.organizationContributionCents,
      });
      await tx.organizationCreditTransaction.updateMany({
        where: { enrollmentId: enrollment.id, status: "RESERVED" },
        data: { status: "COMMITTED", committedAt: new Date() },
      });
      const unlocked = await tx.enrollment.update({
        where: { id: enrollment.id },
        data: { lifecycle: "ACTIVE", status: "IN_PROGRESS", startedAt: new Date() },
        include: { course: true, learnerProfile: true },
      });
      await tx.payment.create({
        data: { enrollmentId: enrollment.id, currency: course.currency, ...priced.payment },
      });
      await redeemCouponUsage(tx, enrollment.id);
      return { enrollment: unlocked, created: true as const };
    }

    if (lifecycle === "PAYMENT_REQUIRED" || lifecycle === "PENDING_ACCOUNT") {
      await tx.payment.create({
        data: {
          enrollmentId: enrollment.id,
          currency: course.currency,
          ...paymentFromBreakdown(priced.financials, { status: "PENDING" }),
        },
      });
      if (coupon && linkedUser) {
        await reserveOrganizationCredits(tx, {
          organizationId: input.organizationId,
          enrollmentId: enrollment.id,
          amountCredits: priced.financials.organizationContributionCents,
        });
      }
    }

    return { enrollment, created: true as const };
  });
}

function isDroppedEnrollment(row: { lifecycle: EnrollmentLifecycle; status: string }): boolean {
  return row.lifecycle === "CANCELLED" || row.status === "DROPPED";
}

type PricingType = Parameters<typeof settleAssignment>[0]["pricingType"];
type LoadedCourse = {
  id: string;
  organizationId: string | null;
  visibility: "PUBLIC" | "ORGANIZATION";
  currency: string;
  priceCents: number;
  pricingType: PricingType;
  internalPricingType: PricingType | null;
  internalPriceCents: number | null;
  instructorPayoutPercent: number;
  organizationFreeAccesses: { organizationId: string }[];
};

/**
 * API assignments represent organization members. For an organization-owned course,
 * charge the configured member price when it is also public; internal-only courses
 * already use their regular price for members. External mentor courses keep their
 * regular price and existing organization grant/coupon behavior.
 */
function pathmentPriceForOrganization(
  course: Pick<LoadedCourse, "organizationId" | "visibility" | "pricingType" | "priceCents" | "internalPricingType" | "internalPriceCents">,
  organizationId: string,
): { pricingType: PricingType; priceCents: number } {
  if (course.organizationId !== organizationId || course.visibility !== "PUBLIC" || !course.internalPricingType) {
    return { pricingType: course.pricingType, priceCents: course.priceCents };
  }
  return {
    pricingType: course.internalPricingType,
    priceCents: course.internalPricingType === "PAID" ? course.internalPriceCents ?? course.priceCents : 0,
  };
}

/**
 * Re-activates an organization enrollment that was dropped (cancelled, seat and credits released).
 * Takes a new seat and runs the same pricing, coupon and credit rules as a new Pathment enrollment.
 */
async function reactivateDroppedPathmentEnrollment(
  db: PrismaClient,
  row: { id: string; userId: string | null; startedAt: Date | null },
  course: LoadedCourse,
  input: PathmentEnrollmentInput,
  assignmentId: string,
  email: string,
  linkedUserId: string | null
) {
  const price = pathmentPriceForOrganization(course, input.organizationId);
  return db.$transaction(async (tx) => {
    const allocation = await tx.organizationCourse.findUnique({
      where: { organizationId_courseId: { organizationId: input.organizationId, courseId: input.courseId } },
    });
    assertOrganizationCourseAllocation(allocation!);
    await consumeEnrollmentSlot(tx, allocation!.id);

    const learnerProfile = await tx.learnerProfile.upsert({
      where: { email },
      create: { email, userId: linkedUserId, linkedAt: linkedUserId ? new Date() : null },
      update: linkedUserId ? { userId: linkedUserId, linkedAt: new Date() } : {},
    });

    const organizationListed = course.organizationFreeAccesses.length > 0;
    const preview = settleAssignment({
      pricingType: price.pricingType,
      channel: "pathment",
      organizationListed,
      originalAmountCents: price.priceCents,
      instructorPayoutPercent: course.instructorPayoutPercent,
    });
    const lifecycle: EnrollmentLifecycle = linkedUserId
      ? (preview.grantsAccess ? "ACTIVE" : "PAYMENT_REQUIRED")
      : "PENDING_ACCOUNT";
    const accessGranted = lifecycle === "ACTIVE";

    let enrollment = await tx.enrollment.update({
      where: { id: row.id },
      data: {
        userId: linkedUserId ?? row.userId,
        learnerProfileId: learnerProfile.id,
        organizationId: input.organizationId,
        source: "PATHMENT",
        externalMentorId: input.mentorId?.trim() || null,
        externalAssignmentId: assignmentId,
        lifecycle,
        status: accessGranted ? "IN_PROGRESS" : "ASSIGNED",
        startedAt: accessGranted ? row.startedAt ?? new Date() : null,
      },
      include: { course: true, learnerProfile: true },
    });

    if (preview.priority.fundingSource === "free" || preview.priority.fundingSource === "organization_free") {
      await tx.payment.upsert({
        where: { enrollmentId: row.id },
        create: { enrollmentId: row.id, currency: course.currency, ...preview.payment },
        update: preview.payment,
      });
      return enrollment;
    }

    const coupon = preview.priority.skipOrganizationCoupon ? null : await issueCouponForEnrollment(tx, {
      organizationId: input.organizationId,
      courseId: course.id,
      enrollmentId: row.id,
      userId: linkedUserId,
      learnerEmail: email,
      assignedById: input.mentorId?.trim() || null,
    });
    const priced = settleAssignment({
      pricingType: price.pricingType,
      channel: "pathment",
      organizationListed: false,
      originalAmountCents: price.priceCents,
      instructorPayoutPercent: course.instructorPayoutPercent,
      organizationContributionPercent: coupon?.percentOff,
    });

    if (coupon && priced.grantsAccess && linkedUserId) {
      await reserveOrganizationCredits(tx, {
        organizationId: input.organizationId,
        enrollmentId: row.id,
        amountCredits: priced.financials.organizationContributionCents,
      });
      await tx.organizationCreditTransaction.updateMany({
        where: { enrollmentId: row.id, status: "RESERVED" },
        data: { status: "COMMITTED", committedAt: new Date() },
      });
      enrollment = await tx.enrollment.update({
        where: { id: row.id },
        data: { lifecycle: "ACTIVE", status: "IN_PROGRESS", startedAt: row.startedAt ?? new Date() },
        include: { course: true, learnerProfile: true },
      });
      await tx.payment.upsert({
        where: { enrollmentId: row.id },
        create: { enrollmentId: row.id, currency: course.currency, ...priced.payment },
        update: priced.payment,
      });
      await redeemCouponUsage(tx, row.id);
      return enrollment;
    }

    if (lifecycle === "PAYMENT_REQUIRED" || lifecycle === "PENDING_ACCOUNT") {
      const pending = paymentFromBreakdown(priced.financials, { status: "PENDING" });
      await tx.payment.upsert({
        where: { enrollmentId: row.id },
        create: { enrollmentId: row.id, currency: course.currency, ...pending },
        update: pending,
      });
      if (coupon && linkedUserId) {
        await reserveOrganizationCredits(tx, {
          organizationId: input.organizationId,
          enrollmentId: row.id,
          amountCredits: priced.financials.organizationContributionCents,
        });
      }
    }
    return enrollment;
  });
}
