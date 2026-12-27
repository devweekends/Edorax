import type { Request, Response } from "express";
import * as organizations from "../services/organizations/members.js";
import { created, noContent, ok } from "../utils/responses.js";
import { createBillingPortalSession, createOrganizationCoupon, organizationCoupons, startCreditPurchase, startSeatPurchase } from "../services/organizations/billing.js";
import { assignClassSeat, assignMemberSeat, organizationSeatInventory } from "../services/organizations/seats.js";
import { createBulkInvites } from "../services/organizations/members.js";
import { organizationReport, organizationReportCsv, type OrganizationReportFilters } from "../services/organizations/reports.js";
import { loadCompanyOrgDashboard } from "../services/organizations/company-dashboard.js";
import { listOrganizationEvents } from "../services/organizations/audit.js";
import { loadOrganizationMentorMonitoring } from "../services/organizations/mentor-monitoring.js";
import { createCourse } from "../services/teach/courses.js";
import { rotateOrganizationCredential } from "../services/organizations/credentials.js";
import { requireEducationOrganization, requireOrganizationAdmin } from "../services/organizations/members.js";
import { listOrganizationEnrollments } from "../services/organizations/enrollments.js";
import * as shares from "../services/organizations/shares.js";
import { saveWeeklyReportSchedule } from "../services/organizations/scheduled-reports.js";
import { loadEducatorOrgDashboard } from "../services/organizations/educator-dashboard.js";
import { getMyOrganizationPolicy, requestOrganizationJoin, resolveOrganizationJoinRequest, updateOrganizationPolicy } from "../services/organizations/policies.js";
import { holdForApproval, type GatedOperation } from "../services/approvals/engine.js";

const param = (req: Request, name: string) => req.params[name] as string;

/** Answers 202 and returns true when the action has to wait for approval. */
async function heldForApproval(req: Request, res: Response, operation: GatedOperation): Promise<boolean> {
  const approvalRequest = await holdForApproval(req.user!, param(req, "organizationId"), operation);
  if (approvalRequest) ok(res, { approvalRequest }, { status: 202 });
  return approvalRequest !== null;
}

// GET /api/v1/organizations
export async function listMine(req: Request, res: Response) {
  ok(res, await organizations.listMyOrganizations(req.user!));
}

// GET /api/v1/organizations/:organizationId
export async function show(req: Request, res: Response) {
  ok(res, await organizations.loadOrganization(req.user!, param(req, "organizationId")));
}

// GET /api/v1/organizations/:organizationId/educator-dashboard
export async function educatorDashboard(req: Request, res: Response) {
  ok(res, await loadEducatorOrgDashboard(req.user!, param(req, "organizationId")));
}

// PATCH /api/v1/organizations/:organizationId
export async function rename(req: Request, res: Response) {
  ok(res, await organizations.renameOrganization(req.user!, param(req, "organizationId"), req.body.name));
}

export async function updateBillingProfile(req: Request, res: Response) {
  ok(res, await organizations.updateOrganizationBillingProfile(req.user!, param(req, "organizationId"), req.body));
}

export async function setEmailDomain(req: Request, res: Response) {
  if (await heldForApproval(req, res, { action: "EMAIL_DOMAIN_CHANGE", emailDomain: req.body.emailDomain })) return;
  ok(res, await organizations.setOrganizationEmailDomain(req.user!, param(req, "organizationId"), req.body.emailDomain));
}

export async function getPolicy(req: Request, res: Response) {
  ok(res, await getMyOrganizationPolicy(req.user!, param(req, "organizationId")));
}

export async function updatePolicy(req: Request, res: Response) {
  ok(res, await updateOrganizationPolicy(req.user!, param(req, "organizationId"), req.body));
}

export async function requestJoin(req: Request, res: Response) {
  created(res, await requestOrganizationJoin(req.user!, param(req, "organizationId")));
}

export async function resolveJoinRequest(req: Request, res: Response) {
  ok(res, await resolveOrganizationJoinRequest(req.user!, param(req, "organizationId"), param(req, "requestId"), req.body.approved));
}

// PATCH /api/v1/organizations/:organizationId/members/:userId
export async function changeRole(req: Request, res: Response) {
  if (await heldForApproval(req, res, { action: "MEMBER_ROLE_CHANGE", userId: param(req, "userId"), role: req.body.role })) return;
  ok(res, await organizations.changeMemberRole(req.user!, param(req, "organizationId"), param(req, "userId"), req.body.role));
}

// DELETE /api/v1/organizations/:organizationId/members/:userId (an admin removing someone, or a member leaving)
export async function removeMember(req: Request, res: Response) {
  // Leaving an organisation yourself never needs approval.
  const leaving = param(req, "userId") === req.user!.id;
  if (!leaving && (await heldForApproval(req, res, { action: "MEMBER_REMOVE", userId: param(req, "userId") }))) return;
  await organizations.removeMember(req.user!, param(req, "organizationId"), param(req, "userId"));
  noContent(res);
}

// POST /api/v1/organizations/:organizationId/invites
export async function createInvite(req: Request, res: Response) {
  if (req.body.role === "ADMIN" && (await heldForApproval(req, res, { action: "ADMIN_INVITE", email: req.body.email ?? null }))) return;
  created(res, await organizations.createInvite(req.user!, param(req, "organizationId"), req.body));
}

export async function createBulkInvitesAction(req: Request, res: Response) {
  created(res, await createBulkInvites(req.user!, param(req, "organizationId"), req.body));
}

export async function createOrganizationCourse(req: Request, res: Response) {
  created(res, await createCourse(req.user!, { ...req.body, organizationId: param(req, "organizationId") }));
}

export async function setCourseAccess(req: Request, res: Response) {
  ok(res, await organizations.setOrganizationCourseAccess(req.user!, param(req, "organizationId"), param(req, "courseId"), req.body));
}

export async function teachingAccess(req: Request, res: Response) {
  const canTeach = req.user?.role === "ADMIN" || (req.user?.id ? await organizations.hasOrganizationMentoringRole(req.user.id) : false);
  ok(res, { canTeach });
}

// DELETE /api/v1/organizations/:organizationId/invites/:inviteId
export async function revokeInvite(req: Request, res: Response) {
  await organizations.revokeInvite(req.user!, param(req, "organizationId"), param(req, "inviteId"));
  noContent(res);
}

// GET /api/v1/organizations/invites/:token (public)
export async function previewInvite(req: Request, res: Response) {
  ok(res, await organizations.getInvitePreview(param(req, "token")));
}

// POST /api/v1/organizations/invites/:token/accept
export async function acceptInvite(req: Request, res: Response) {
  ok(res, await organizations.acceptInvite(req.user!, param(req, "token")));
}

export async function createCreditCheckout(req: Request, res: Response) {
  ok(res, await startCreditPurchase(req.user!, param(req, "organizationId"), req.body.credits));
}

export async function createSeatCheckout(req: Request, res: Response) {
  ok(res, await startSeatPurchase(req.user!, param(req, "organizationId"), req.body.courseId, req.body.seats));
}

export async function listCoupons(req: Request, res: Response) {
  ok(res, await organizationCoupons(req.user!, param(req, "organizationId")));
}

export async function createCoupon(req: Request, res: Response) {
  created(res, await createOrganizationCoupon(req.user!, param(req, "organizationId"), { ...req.body, expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null }));
}

export async function billingPortal(req: Request, res: Response) {
  ok(res, await createBillingPortalSession(req.user!, param(req, "organizationId")));
}

export async function listSeatInventory(req: Request, res: Response) {
  ok(res, await organizationSeatInventory(req.user!, param(req, "organizationId")));
}

export async function assignMemberCourseSeat(req: Request, res: Response) {
  created(res, await assignMemberSeat(req.user!, param(req, "organizationId"), req.body.courseId, req.body.userId));
}

export async function assignClassCourseSeat(req: Request, res: Response) {
  created(res, await assignClassSeat(req.user!, param(req, "organizationId"), req.body.courseId, req.body.classId));
}

export async function report(req: Request, res: Response) {
  ok(res, await organizationReport(req.user!, param(req, "organizationId"), req.query as OrganizationReportFilters));
}

export async function companyDashboard(req: Request, res: Response) {
  ok(res, await loadCompanyOrgDashboard(req.user!, param(req, "organizationId")));
}

export async function reportCsv(req: Request, res: Response) {
  res.type("text/csv; charset=utf-8").attachment("organization-report.csv").send(await organizationReportCsv(req.user!, param(req, "organizationId"), req.query as OrganizationReportFilters));
}

export async function monitoring(req: Request, res: Response) {
  ok(res, await loadOrganizationMentorMonitoring(req.user!, param(req, "organizationId")));
}

export async function auditLog(req: Request, res: Response) {
  const organizationId = param(req, "organizationId");
  await organizations.requireOrganizationAdmin(req.user!, organizationId);
  ok(res, await listOrganizationEvents(organizationId));
}

export async function scheduleReport(req: Request, res: Response) {
  const organizationId = param(req, "organizationId");
  await organizations.requireOrganizationAdmin(req.user!, organizationId);
  created(res, await saveWeeklyReportSchedule({ organizationId, email: req.body.email, dayOfWeek: req.body.dayOfWeek }));
}

export async function rotateCredential(req: Request, res: Response) {
  created(res, await rotateOrganizationCredential(req.user!, param(req, "organizationId")));
}

export async function getShareCodeAction(req: Request, res: Response) { ok(res, await shares.getShareCode(req.user!, param(req, "organizationId"))); }
export async function listSharesAction(req: Request, res: Response) { ok(res, await shares.listShares(req.user!, param(req, "organizationId"))); }
export async function createShareAction(req: Request, res: Response) { created(res, await shares.createShare(req.user!, param(req, "organizationId"), req.body)); }
export async function acceptShareAction(req: Request, res: Response) { ok(res, await shares.acceptShare(req.user!, param(req, "organizationId"), param(req, "shareId"))); }
export async function declineShareAction(req: Request, res: Response) { ok(res, await shares.declineShare(req.user!, param(req, "organizationId"), param(req, "shareId"))); }
export async function revokeShareAction(req: Request, res: Response) { ok(res, await shares.revokeShare(req.user!, param(req, "organizationId"), param(req, "shareId"))); }

export async function setCoursesAccessBulk(req: Request, res: Response) {
  ok(res, await organizations.setOrganizationCoursesAccessBulk(req.user!, param(req, "organizationId"), req.body));
}

export async function createSharesBulkAction(req: Request, res: Response) { created(res, await shares.createSharesBulk(req.user!, param(req, "organizationId"), req.body)); }

export async function organizationWalletAction(req: Request, res: Response) {
  await requireEducationOrganization(param(req, "organizationId"), "a seller wallet");
  const organizationId = param(req, "organizationId");
  await requireOrganizationAdmin(req.user!, organizationId);
  const { getOrganizationWallet } = await import("../services/financials/withdrawals.js");
  const { instructorWithdrawalsEnabled } = await import("../middlewares/instructor-withdrawals.js");
  ok(res, { ...await getOrganizationWallet(organizationId), withdrawalsEnabled: instructorWithdrawalsEnabled() });
}

export async function organizationWithdrawAction(req: Request, res: Response) {
  await requireEducationOrganization(param(req, "organizationId"), "payouts");
  const organizationId = param(req, "organizationId");
  await requireOrganizationAdmin(req.user!, organizationId);
  const { requestOrganizationWithdrawal } = await import("../services/financials/withdrawals.js");
  created(res, await requestOrganizationWithdrawal(organizationId, req.user!.id, String(req.body.note ?? "")));
}

export async function listEnrollmentsAction(req: Request, res: Response) {
  const q = req.query as Record<string, string | undefined>;
  ok(res, await listOrganizationEnrollments(req.user!, param(req, "organizationId"), {
    courseId: q.courseId || undefined,
    audience: q.audience === "MEMBER" || q.audience === "EXTERNAL" ? q.audience : undefined,
    status: ["ACTIVE", "COMPLETED", "PAYMENT_REQUIRED", "CANCELLED"].includes(q.status ?? "") ? (q.status as "ACTIVE") : undefined,
    q: q.q, page: q.page ? Number(q.page) || 1 : 1,
  }));
}

export async function listCampaignsAction(req: Request, res: Response) {
  await requireEducationOrganization(param(req, "organizationId"), "platform campaigns");
  const { listOrganizationCampaigns } = await import("../services/teach/campaigns.js");
  ok(res, await listOrganizationCampaigns(req.user!, param(req, "organizationId")));
}

export async function participateCampaignAction(req: Request, res: Response) {
  await requireEducationOrganization(param(req, "organizationId"), "platform campaigns");
  const { setOrganizationCampaignParticipation } = await import("../services/teach/campaigns.js");
  ok(res, await setOrganizationCampaignParticipation(req.user!, param(req, "organizationId"), param(req, "campaignId"), req.body.courseIds));
}

export async function listCourseCouponsAction(req: Request, res: Response) {
  await requireEducationOrganization(param(req, "organizationId"), "course coupons");
  const { listOrganizationCourseCoupons } = await import("../services/organizations/course-coupons.js");
  ok(res, await listOrganizationCourseCoupons(req.user!, param(req, "organizationId")));
}

export async function createCourseCouponAction(req: Request, res: Response) {
  await requireEducationOrganization(param(req, "organizationId"), "course coupons");
  const { createOrganizationCourseCoupon } = await import("../services/organizations/course-coupons.js");
  created(res, await createOrganizationCourseCoupon(req.user!, param(req, "organizationId"), param(req, "courseId"), req.body));
}

export async function setCourseCouponActiveAction(req: Request, res: Response) {
  await requireEducationOrganization(param(req, "organizationId"), "course coupons");
  const { setOrganizationCourseCouponActive } = await import("../services/organizations/course-coupons.js");
  await setOrganizationCourseCouponActive(req.user!, param(req, "organizationId"), param(req, "courseId"), param(req, "couponId"), req.body.active);
  noContent(res);
}
