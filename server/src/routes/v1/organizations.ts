import { Router } from "express";
import * as organizations from "../../controllers/organizations.js";
import * as approvals from "../../controllers/approvals.js";
import { approvalDecisionBody, approvalRequestParams, approvalWorkflowParams, saveApprovalWorkflowBody } from "../../validations/approvals.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireVerified } from "../../middlewares/require-verified.js";
import { requireInstructorWithdrawals } from "../../middlewares/instructor-withdrawals.js";
import { createInstructorCouponBody, instructorCouponActiveBody, participateCampaignBody, requestWithdrawalBody } from "../../validations/teach.js";
import { validate, validateParams } from "../../middlewares/validate.js";
import {
  changeMemberRoleBody,
  createOrganizationInviteBody,
  organizationIdParams,
  organizationInviteParams,
  organizationJoinRequestParams,
  organizationJoinRequestDecisionBody,
  organizationInviteTokenParams,
  organizationMemberParams,
  organizationCreditCheckoutBody,
  organizationBillingProfileBody,
  organizationCouponBody,
  organizationSeatCheckoutBody,
  organizationMemberSeatBody,
  organizationClassSeatBody,
  bulkOrganizationInvitesBody,
  organizationDomainBody,
  organizationPolicyUpdateBody,
  createOrganizationCourseBody,
  organizationCourseAccessBody,
  organizationCourseParams,
  organizationReportQuery,
  organizationReportScheduleBody,
  renameOrganizationBody,
  organizationShareParams,
  organizationCampaignParams,
  organizationCourseCouponParams,
  createOrganizationShareBody,
  organizationCoursesBulkAccessBody,
  createOrganizationSharesBulkBody,
} from "../../validations/organizations.js";

// Organisations people run themselves. Platform admins manage every organisation
// (credentials, credits, free access) under /admin/organizations.
const router = Router();

// Invite links come first, so "invites" is never read as an organisation id.
router.get("/invites/:token", validateParams(organizationInviteTokenParams), organizations.previewInvite);
router.post("/invites/:token/accept", authenticate, requireVerified, validateParams(organizationInviteTokenParams), organizations.acceptInvite);

router.use(authenticate, requireVerified);
router.get("/teaching-access", organizations.teachingAccess);
router.get("/", organizations.listMine);
router.get("/:organizationId", validateParams(organizationIdParams), organizations.show);
router.get("/:organizationId/educator-dashboard", validateParams(organizationIdParams), organizations.educatorDashboard);
router.patch("/:organizationId", validate({ params: organizationIdParams, body: renameOrganizationBody }), organizations.rename);
router.patch("/:organizationId/billing", validate({ params: organizationIdParams, body: organizationBillingProfileBody }), organizations.updateBillingProfile);
router.patch("/:organizationId/email-domain", validate({ params: organizationIdParams, body: organizationDomainBody }), organizations.setEmailDomain);
router.get("/:organizationId/policy", validateParams(organizationIdParams), organizations.getPolicy);
router.put("/:organizationId/policy", validate({ params: organizationIdParams, body: organizationPolicyUpdateBody }), organizations.updatePolicy);
router.post("/:organizationId/join-request", validateParams(organizationIdParams), organizations.requestJoin);
router.patch("/:organizationId/join-requests/:requestId", validate({ params: organizationJoinRequestParams, body: organizationJoinRequestDecisionBody }), organizations.resolveJoinRequest);
router.post("/:organizationId/billing/portal", validateParams(organizationIdParams), organizations.billingPortal);
router.post("/:organizationId/billing/credits/checkout", validate({ params: organizationIdParams, body: organizationCreditCheckoutBody }), organizations.createCreditCheckout);
router.post("/:organizationId/billing/seats/checkout", validate({ params: organizationIdParams, body: organizationSeatCheckoutBody }), organizations.createSeatCheckout);
router.get("/:organizationId/seats", validateParams(organizationIdParams), organizations.listSeatInventory);
router.post("/:organizationId/credentials/rotate", validateParams(organizationIdParams), organizations.rotateCredential);
router.post("/:organizationId/seats/members", validate({ params: organizationIdParams, body: organizationMemberSeatBody }), organizations.assignMemberCourseSeat);
router.post("/:organizationId/seats/classes", validate({ params: organizationIdParams, body: organizationClassSeatBody }), organizations.assignClassCourseSeat);
router.get("/:organizationId/reports.csv", validate({ params: organizationIdParams, query: organizationReportQuery }), organizations.reportCsv);
router.get("/:organizationId/reports", validate({ params: organizationIdParams, query: organizationReportQuery }), organizations.report);
router.get("/:organizationId/monitoring", validateParams(organizationIdParams), organizations.monitoring);
router.get("/:organizationId/company-dashboard", validateParams(organizationIdParams), organizations.companyDashboard);
router.get("/:organizationId/audit-log", validateParams(organizationIdParams), organizations.auditLog);
router.post("/:organizationId/reports/schedule", validate({ params: organizationIdParams, body: organizationReportScheduleBody }), organizations.scheduleReport);
router.get("/:organizationId/coupons", validateParams(organizationIdParams), organizations.listCoupons);
router.post("/:organizationId/coupons", validate({ params: organizationIdParams, body: organizationCouponBody }), organizations.createCoupon);
router.patch("/:organizationId/members/:userId", validate({ params: organizationMemberParams, body: changeMemberRoleBody }), organizations.changeRole);
router.delete("/:organizationId/members/:userId", validateParams(organizationMemberParams), organizations.removeMember);
router.post("/:organizationId/invites", validate({ params: organizationIdParams, body: createOrganizationInviteBody }), organizations.createInvite);
router.post("/:organizationId/invites/bulk", validate({ params: organizationIdParams, body: bulkOrganizationInvitesBody }), organizations.createBulkInvitesAction);
router.post("/:organizationId/courses", validate({ params: organizationIdParams, body: createOrganizationCourseBody }), organizations.createOrganizationCourse);
router.patch("/:organizationId/courses/access", validate({ params: organizationIdParams, body: organizationCoursesBulkAccessBody }), organizations.setCoursesAccessBulk);
router.patch("/:organizationId/courses/:courseId/access", validate({ params: organizationCourseParams, body: organizationCourseAccessBody }), organizations.setCourseAccess);
router.get("/:organizationId/enrollments", validateParams(organizationIdParams), organizations.listEnrollmentsAction);
router.get("/:organizationId/campaigns", validateParams(organizationIdParams), organizations.listCampaignsAction);
router.post("/:organizationId/campaigns/:campaignId/participate", validate({ params: organizationCampaignParams, body: participateCampaignBody }), organizations.participateCampaignAction);
router.get("/:organizationId/course-coupons", validateParams(organizationIdParams), organizations.listCourseCouponsAction);
router.post("/:organizationId/courses/:courseId/coupons", validate({ params: organizationCourseParams, body: createInstructorCouponBody }), organizations.createCourseCouponAction);
router.patch("/:organizationId/courses/:courseId/coupons/:couponId", validate({ params: organizationCourseCouponParams, body: instructorCouponActiveBody }), organizations.setCourseCouponActiveAction);
router.get("/:organizationId/wallet", validateParams(organizationIdParams), organizations.organizationWalletAction);
router.post("/:organizationId/wallet/withdraw", requireInstructorWithdrawals, validate({ params: organizationIdParams, body: requestWithdrawalBody }), organizations.organizationWithdrawAction);
router.get("/:organizationId/share-code", validateParams(organizationIdParams), organizations.getShareCodeAction);
router.get("/:organizationId/shares", validateParams(organizationIdParams), organizations.listSharesAction);
router.post("/:organizationId/shares/bulk", validate({ params: organizationIdParams, body: createOrganizationSharesBulkBody }), organizations.createSharesBulkAction);
router.post("/:organizationId/shares", validate({ params: organizationIdParams, body: createOrganizationShareBody }), organizations.createShareAction);
router.post("/:organizationId/shares/:shareId/accept", validateParams(organizationShareParams), organizations.acceptShareAction);
router.post("/:organizationId/shares/:shareId/decline", validateParams(organizationShareParams), organizations.declineShareAction);
router.post("/:organizationId/shares/:shareId/revoke", validateParams(organizationShareParams), organizations.revokeShareAction);
router.get("/:organizationId/approval-workflows", validateParams(organizationIdParams), approvals.listWorkflows);
router.put("/:organizationId/approval-workflows/:action", validate({ params: approvalWorkflowParams, body: saveApprovalWorkflowBody }), approvals.saveWorkflow);
router.get("/:organizationId/approvals", validateParams(organizationIdParams), approvals.listRequests);
router.post("/:organizationId/approvals/:requestId/decision", validate({ params: approvalRequestParams, body: approvalDecisionBody }), approvals.decide);
router.post("/:organizationId/approvals/:requestId/cancel", validateParams(approvalRequestParams), approvals.cancel);
router.delete("/:organizationId/invites/:inviteId", validateParams(organizationInviteParams), organizations.revokeInvite);

export default router;
