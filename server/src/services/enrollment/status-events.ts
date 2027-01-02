import type { EnrollStatus, Prisma } from "../../generated/prisma/index.js";

// Record changes in the transaction that updates the enrollment.
export const ENROLLMENT_STATUS_REASONS = {
  /** First lesson activity moved the enrollment from ASSIGNED to IN_PROGRESS. */
  STARTED: "STARTED",
  /** Every lesson was done and the review requirement was met. */
  COMPLETED: "COMPLETED",
  /** A dropped learner came back and studied again. */
  REACTIVATED: "REACTIVATED",
  /** A completed course went back to in progress (for example new lessons were added). */
  REOPENED: "REOPENED",
  /** The organization cancelled the enrollment through the Pathment integration. */
  ORG_CANCELLED: "ORG_CANCELLED",
} as const;
export type EnrollmentStatusReason = (typeof ENROLLMENT_STATUS_REASONS)[keyof typeof ENROLLMENT_STATUS_REASONS];

/** Why an automatic status change happened, from the status it left and the one it reached. */
export function progressStatusReason(from: EnrollStatus, to: EnrollStatus): EnrollmentStatusReason {
  if (to === "COMPLETED") return ENROLLMENT_STATUS_REASONS.COMPLETED;
  if (from === "DROPPED") return ENROLLMENT_STATUS_REASONS.REACTIVATED;
  if (from === "COMPLETED") return ENROLLMENT_STATUS_REASONS.REOPENED;
  return ENROLLMENT_STATUS_REASONS.STARTED;
}

/** Writes one status event; does nothing when the status did not actually change. */
export async function recordEnrollmentStatusChange(
  tx: Prisma.TransactionClient,
  input: {
    enrollmentId: string;
    courseId: string;
    from: EnrollStatus | null;
    to: EnrollStatus;
    reason: EnrollmentStatusReason;
  },
): Promise<void> {
  if (input.from === input.to) return;
  await tx.enrollmentStatusEvent.create({
    data: {
      enrollmentId: input.enrollmentId,
      courseId: input.courseId,
      fromStatus: input.from,
      toStatus: input.to,
      reason: input.reason,
    },
  });
}
