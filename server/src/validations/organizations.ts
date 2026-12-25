import { z } from "zod";
import { email, id, params } from "./common.js";

const name = z.string().trim().min(2, "Give the organisation a name.").max(120);
const role = z.enum(["ADMIN", "LEARNER", "MENTOR"]);

export const organizationIdParams = params("organizationId");
export const organizationMemberParams = z.object({ organizationId: id, userId: id });
export const organizationCourseParams = z.object({ organizationId: id, courseId: id });
export const organizationInviteParams = z.object({ organizationId: id, inviteId: id });
export const organizationJoinRequestParams = z.object({ organizationId: id, requestId: id });
export const organizationJoinRequestDecisionBody = z.object({ approved: z.boolean() });
export const organizationInviteTokenParams = z.object({ token: z.string().trim().min(16).max(64) });

export const renameOrganizationBody = z.object({ name });
export const changeMemberRoleBody = z.object({ role });
/** No email makes an open link: anyone who opens it first can use it. */
export const createOrganizationInviteBody = z.object({ role, email: email.nullable().optional() });
export const bulkOrganizationInvitesBody = z.object({
  role: z.enum(["LEARNER", "MENTOR"]),
  emails: z.array(email).min(1).max(500),
});
export const organizationCreditCheckoutBody = z.object({ credits: z.number().int().min(5000).max(1_000_000) });
export const organizationSeatCheckoutBody = z.object({ courseId: id, seats: z.number().int().min(1).max(10000) });
export const organizationMemberSeatBody = z.object({ courseId: id, userId: id });
export const organizationClassSeatBody = z.object({ courseId: id, classId: id });
export const organizationBillingProfileBody = z.object({
  billingEmail: email.nullable(),
  purchaseOrder: z.string().trim().max(80).nullable(),
});
export const organizationDomainBody = z.object({ emailDomain: z.string().trim().max(253).nullable() });
export const organizationPolicySettings = z.object({
  joinMode: z.enum(["INVITE_ONLY", "APPROVAL_REQUIRED", "DOMAIN_AUTO_JOIN"]),
  instructorsCanCreateClasses: z.boolean(),
  learnersCanJoinClasses: z.boolean(),
  fullSeatBehavior: z.enum(["REJECT", "UNPAID_JOIN"]),
  reportsEnabled: z.boolean(),
  csvExportsEnabled: z.boolean(),
});
export const organizationPolicyUpdateBody = organizationPolicySettings;
export const organizationPolicyOverrideBody = z.object({ overrides: organizationPolicySettings.partial() });
export const createOrganizationCourseBody = z.object({ title: z.string().trim().min(3).max(160), description: z.string().trim().max(5000).optional() });
export const organizationCourseAccessBody = z.object({
  setting: z.enum(["PUBLIC", "ORGANIZATION", "DRAFT"]),
  pricingType: z.enum(["FREE", "PAID"]),
  priceCents: z.number().int().min(0).max(100_000_000),
  currency: z.string().trim().length(3).regex(/^[A-Za-z]{3}$/),
  /** Members' price. Only used when setting is PUBLIC (internal and external); ignored otherwise. */
  internalPricingType: z.enum(["FREE", "PAID"]).optional(),
  internalPriceCents: z.number().int().min(0).max(100_000_000).optional(),
}).refine((value) => value.pricingType !== "PAID" || value.priceCents > 0, { message: "Paid courses need a price greater than zero." })
  .refine((value) => value.setting !== "PUBLIC" || value.internalPricingType !== "PAID" || (value.internalPriceCents ?? 0) > 0, { message: "Set an internal price greater than zero, or make it free for members." });
export const organizationReportScheduleBody = z.object({ email, dayOfWeek: z.number().int().min(0).max(6) });
export const organizationCouponBody = z.object({
  label: z.string().trim().min(2).max(100),
  courseId: id.nullable().optional(),
  code: z.string().trim().min(3).max(32).nullable().optional(),
  percentOff: z.number().int().min(1).max(100).default(100),
  maxRedemptions: z.number().int().min(1).max(100000),
  maxSpendCents: z.number().int().min(1).max(100_000_000),
  expiresAt: z.string().datetime().nullable().optional(),
});

export const organizationShareParams = z.object({ organizationId: id, shareId: id });
export const createOrganizationShareBody = z.object({
  courseId: id,
  recipientShareCode: z.string().trim().min(6).max(40),
  seats: z.number().int().min(1).max(100000),
  pricingType: z.enum(["FREE", "PAID"]),
  priceCents: z.number().int().min(0).max(100_000_000),
  currency: z.string().trim().length(3).regex(/^[A-Za-z]{3}$/),
}).refine((value) => value.pricingType !== "PAID" || value.priceCents > 0, { message: "A paid share needs a price per seat greater than zero." });

export const organizationCoursesBulkAccessBody = z.object({
  courseIds: z.array(id).min(1).max(100),
  setting: z.enum(["PUBLIC", "ORGANIZATION", "DRAFT"]),
  pricingType: z.enum(["FREE", "PAID"]).optional(),
  priceCents: z.number().int().min(0).max(100_000_000).optional(),
  currency: z.string().trim().length(3).regex(/^[A-Za-z]{3}$/).optional(),
  internalPricingType: z.enum(["FREE", "PAID"]).optional(),
  internalPriceCents: z.number().int().min(0).max(100_000_000).optional(),
}).refine((value) => value.setting === "DRAFT" || value.pricingType !== undefined, { message: "Choose a price for these courses." })
  .refine((value) => value.pricingType !== "PAID" || (value.priceCents ?? 0) > 0, { message: "Paid courses need a price greater than zero." })
  .refine((value) => value.setting !== "PUBLIC" || value.internalPricingType !== "PAID" || (value.internalPriceCents ?? 0) > 0, { message: "Set an internal price greater than zero, or make it free for members." });

export const createOrganizationSharesBulkBody = z.object({
  courseIds: z.array(id).min(1).max(100),
  recipientShareCode: z.string().trim().min(6).max(40),
  seats: z.number().int().min(1).max(100000),
  pricingType: z.enum(["FREE", "PAID"]),
  priceCents: z.number().int().min(0).max(100_000_000),
  currency: z.string().trim().length(3).regex(/^[A-Za-z]{3}$/),
}).refine((value) => value.pricingType !== "PAID" || value.priceCents > 0, { message: "A paid share needs a price per seat greater than zero." });

export const organizationCampaignParams = z.object({ organizationId: id, campaignId: id });
export const organizationCourseCouponParams = z.object({ organizationId: id, courseId: id, couponId: id });

const optionalQueryId = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  id.optional(),
);
const optionalReportStatus = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.enum(["completed", "in_progress", "not_started", "overdue"]).optional(),
);
const optionalSearch = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().max(200).optional(),
);

export const organizationReportQuery = z.object({
  teamId: optionalQueryId,
  courseId: optionalQueryId,
  status: optionalReportStatus,
  search: optionalSearch,
});
