import { instructorWithdrawalsEnabled } from "../middlewares/instructor-withdrawals.js";
import * as courseImport from "../services/teach/course-import.js";
import type { Request, Response } from "express";
import { created, noContent, ok } from "../utils/responses.js";
import * as workspace from "../services/teach/workspace.js";
import * as dashboard from "../services/teach/dashboard.js";
import * as courses from "../services/teach/courses.js";
import * as modules from "../services/teach/modules.js";
import * as chapters from "../services/teach/chapters.js";
import * as mentees from "../services/teach/mentees.js";
import * as learnerMonitor from "../services/teach/learner-monitor.js";
import { parseMenteeListQuery, wantsMenteeList } from "../services/teach/mentee-list.js";
import { sendLearnerMessages } from "../services/help/messages.js";
import * as kudos from "../services/kudos/service.js";
import * as invites from "../services/teach/invites.js";
import * as enrollments from "../services/teach/enrollments.js";
import * as reports from "../services/teach/reports.js";
import * as diagnostics from "../services/teach/diagnostics.js";
import * as reviews from "../services/teach/reviews.js";
import * as helpInbox from "../services/teach/help-inbox.js";
import * as feedback from "../services/teach/feedback.js";
import * as aiGrading from "../services/teach/ai-grading.js";
import * as helpReplyDraft from "../services/teach/ai/help-reply-draft.js";
import * as courseTeam from "../services/teach/course-team.js";
import * as courseTransfer from "../services/teach/course-transfer.js";
import * as announcements from "../services/teach/announcements.js";
import type {
  ChapterSettingsBody,
  CourseCertificateTemplateBody, CourseSettingsBody,
  CreateChapterBody,
  CreateCourseBody,
  HelpInboxQuery,
  AiGradingBody,
  BulkCourseSettingsBody,
  MoveDirection,
  SubmitReviewBody,
  courseInstructorInviteBody,
  courseTransferOrganizationBody,
  courseTransferEmailBody,
  CreateInstructorCouponBody,
} from "../validations/teach.js";

// Instructor workspace. Every handler runs behind authenticate + requireVerified +
// requireInstructor; the services decide course ownership.

const param = (req: Request, name: string) => req.params[name] as string;

// GET /api/v1/teach/workspace
export async function getWorkspace(req: Request, res: Response) {
  ok(res, await workspace.loadTeachWorkspace(req.user!));
}

// GET /api/v1/teach/dashboard
export async function getDashboard(req: Request, res: Response) {
  ok(res, await dashboard.loadTeachDashboard(req.user!));
}

// GET /api/v1/teach/courses
export async function listCourses(req: Request, res: Response) {
  ok(res, await workspace.loadMentorCourses(req.user!));
}

// POST /api/v1/teach/courses
export async function createCourse(req: Request, res: Response) {
  created(res, await courses.createCourse(req.user!, req.body as CreateCourseBody));
}

// GET /api/v1/teach/courses/:courseSlug/builder
export async function getCourseBuilder(req: Request, res: Response) {
  ok(res, await courses.loadCourseBuilder(req.user!, param(req, "courseSlug")));
}

export async function getCourseSettings(req: Request, res: Response) {
  ok(res, await courses.loadCourseSettings(req.user!, param(req, "courseSlug")));
}

export async function listCourseCoupons(req: Request, res: Response) {
  const coupons = await import("../services/teach/course-coupons.js");
  ok(res, await coupons.listCourseCoupons(req.user!, param(req, "courseSlug")));
}

export async function createCourseCoupon(req: Request, res: Response) {
  const coupons = await import("../services/teach/course-coupons.js");
  created(res, await coupons.createCourseCoupon(req.user!, param(req, "courseId"), req.body as CreateInstructorCouponBody));
}

export async function setCourseCouponActive(req: Request, res: Response) {
  const coupons = await import("../services/teach/course-coupons.js");
  await coupons.setCourseCouponActive(req.user!, param(req, "courseId"), param(req, "couponId"), (req.body as { active: boolean }).active);
  noContent(res);
}

export async function getCourseDraftPreview(req: Request, res: Response) {
  ok(res, await courses.loadCourseDraftPreview(req.user!, param(req, "courseSlug")));
}

export async function getCourseTeam(req: Request, res: Response) {
  ok(res, await courseTeam.loadCourseTeam(req.user!, param(req, "courseSlug")));
}

export async function previewAnnouncement(req: Request, res: Response) {
  ok(res, await announcements.previewAnnouncement(req.user!, param(req, "courseId"), req.body));
}

export async function sendTestAnnouncement(req: Request, res: Response) {
  ok(res, await announcements.sendTestAnnouncement(req.user!, param(req, "courseId"), req.body));
}

export async function sendAnnouncement(req: Request, res: Response) {
  created(res, await announcements.sendAnnouncement(req.user!, param(req, "courseId"), req.body));
}

export async function listAnnouncements(req: Request, res: Response) {
  ok(res, await announcements.listAnnouncements(req.user!, param(req, "courseId")));
}

export async function inviteCourseInstructor(req: Request, res: Response) {
  created(res, await courseTeam.inviteCourseInstructor(req.user!, param(req, "courseId"), req.body as typeof courseInstructorInviteBody._output));
}

export async function acceptCourseInstructorInvite(req: Request, res: Response) {
  ok(res, await courseTeam.acceptCourseInstructorInvite(req.user!, param(req, "token")));
}

export async function removeCourseInstructor(req: Request, res: Response) {
  await courseTeam.removeCourseInstructor(req.user!, param(req, "courseId"), param(req, "userId"));
  noContent(res);
}

export async function revokeCourseInstructorInvite(req: Request, res: Response) {
  await courseTeam.revokeCourseInstructorInvite(req.user!, param(req, "courseId"), param(req, "inviteId"));
  noContent(res);
}

// PATCH /api/v1/teach/courses/:courseId/settings
export async function updateCourseSettings(req: Request, res: Response) {
  await courses.updateCourseSettings(req.user!, param(req, "courseId"), req.body as CourseSettingsBody);
  noContent(res);
}

// PUT /api/v1/teach/courses/:courseId/certificate-template
export async function setCourseCertificateTemplate(req: Request, res: Response) {
  await courses.setCourseCertificateTemplate(req.user!, param(req, "courseId"), req.body as CourseCertificateTemplateBody);
  noContent(res);
}

// POST /api/v1/teach/courses/:courseId/publish
export async function publishCourse(req: Request, res: Response) {
  ok(res, await courses.publishCourse(req.user!, param(req, "courseId")));
}

// POST /api/v1/teach/courses/:courseId/unpublish
export async function unpublishCourse(req: Request, res: Response) {
  const body = req.body as { confirmedWithEnrollments?: boolean };
  ok(res, await courses.unpublishCourse(req.user!, param(req, "courseId"), body));
}

// POST /api/v1/teach/courses/:courseId/restore
export async function restoreCourse(req: Request, res: Response) {
  ok(res, await courses.restoreCourseToDraft(req.user!, param(req, "courseId")));
}

// DELETE /api/v1/teach/courses/:courseId
export async function deleteCourse(req: Request, res: Response) {
  const body = req.body as { confirmedWithEnrollments?: boolean };
  ok(res, await courses.deleteCourse(req.user!, param(req, "courseId"), body));
}

// POST /api/v1/teach/courses/:courseId/modules
export async function createModule(req: Request, res: Response) {
  const { title } = req.body as { title: string };
  created(res, await modules.createModule(req.user!, param(req, "courseId"), title));
}

// PATCH /api/v1/teach/modules/:moduleId
export async function renameModule(req: Request, res: Response) {
  const { title } = req.body as { title: string };
  await modules.renameModule(req.user!, param(req, "moduleId"), title);
  noContent(res);
}

// POST /api/v1/teach/modules/:moduleId/move
export async function moveModule(req: Request, res: Response) {
  const { direction } = req.body as { direction: MoveDirection };
  await modules.moveModule(req.user!, param(req, "moduleId"), direction);
  noContent(res);
}

// POST /api/v1/teach/courses/:courseId/chapters
export async function createChapter(req: Request, res: Response) {
  created(res, await chapters.createChapter(req.user!, param(req, "courseId"), req.body as CreateChapterBody));
}

// POST /api/v1/teach/chapters/:chapterId/move
export async function moveChapter(req: Request, res: Response) {
  const { direction } = req.body as { direction: MoveDirection };
  await chapters.moveChapter(req.user!, param(req, "chapterId"), direction);
  noContent(res);
}

// GET /api/v1/teach/chapters/:chapterId/editor
export async function getChapterEditor(req: Request, res: Response) {
  ok(res, await chapters.loadChapterEditor(req.user!, param(req, "chapterId")));
}

// PATCH /api/v1/teach/chapters/:chapterId/settings
export async function updateChapterSettings(req: Request, res: Response) {
  ok(res, await chapters.updateChapterSettings(req.user!, param(req, "chapterId"), req.body as ChapterSettingsBody));
}

// PUT /api/v1/teach/chapters/:chapterId/draft
export async function saveChapterDraft(req: Request, res: Response) {
  const { source } = req.body as { source: string };
  ok(res, await chapters.saveChapterDraft(req.user!, param(req, "chapterId"), source));
}

// POST /api/v1/teach/chapters/:chapterId/publish
export async function publishChapter(req: Request, res: Response) {
  await chapters.publishChapter(req.user!, param(req, "chapterId"));
  noContent(res);
}

// DELETE /api/v1/teach/chapters/:chapterId
export async function removeChapter(req: Request, res: Response) {
  const body = req.body as { confirmedWithProgress?: boolean };
  await chapters.removeChapter(req.user!, param(req, "chapterId"), body);
  noContent(res);
}

// GET /api/v1/teach/mentees?courseId=
export async function listAllMentees(req: Request, res: Response) {
  const courseId = typeof req.query.courseId === "string" && req.query.courseId.trim() ? req.query.courseId.trim().slice(0, 64) : null;
  const learnerId = typeof req.query.learnerId === "string" && req.query.learnerId.trim() ? req.query.learnerId.trim().slice(0, 64) : null;
  const list = wantsMenteeList(req.query) ? parseMenteeListQuery(req.query) : undefined;
  ok(res, await mentees.loadAllMentees(req.user!, courseId, learnerId, list));
}

// GET /api/v1/teach/learners/:userId/monitor
export async function getLearnerMonitor(req: Request, res: Response) {
  ok(res, await learnerMonitor.loadLearnerMonitor(req.user!, param(req, "userId")));
}

// GET /api/v1/teach/courses/:courseSlug/mentees
export async function listMentees(req: Request, res: Response) {
  const list = wantsMenteeList(req.query) ? parseMenteeListQuery(req.query) : undefined;
  ok(res, await mentees.loadCourseMentees(req.user!, param(req, "courseSlug"), list));
}

// GET /api/v1/teach/courses/:courseSlug/mentees/:enrollmentId
export async function getMenteeEvaluation(req: Request, res: Response) {
  ok(res, await mentees.loadMenteeEvaluationForCourse(req.user!, param(req, "courseSlug"), param(req, "enrollmentId")));
}

// POST /api/v1/teach/courses/:courseId/invites/assign
export async function assignByEmails(req: Request, res: Response) {
  const { emails } = req.body as { emails: string };
  ok(res, await invites.assignByEmails(req.user!, param(req, "courseId"), emails));
}

// POST /api/v1/teach/courses/:courseId/invites/link
export async function createInviteLink(req: Request, res: Response) {
  const result = await invites.createInviteLink(req.user!, param(req, "courseId"));
  if (result.reused) ok(res, result);
  else created(res, result);
}

// DELETE /api/v1/teach/courses/:courseId/invites/:inviteId
export async function revokeInvite(req: Request, res: Response) {
  await invites.revokeInvite(req.user!, param(req, "courseId"), param(req, "inviteId"));
  noContent(res);
}

// POST /api/v1/teach/enrollments/:enrollmentId/nudge
export async function nudgeMentee(req: Request, res: Response) {
  await enrollments.nudgeMentee(req.user!, param(req, "enrollmentId"));
  noContent(res);
}

// POST /api/v1/teach/enrollments/:enrollmentId/repair-progress
export async function repairProgress(req: Request, res: Response) {
  await enrollments.repairProgress(req.user!, param(req, "enrollmentId"));
  noContent(res);
}

// GET /api/v1/teach/courses/:courseSlug/reports?chapterId=
export async function getCourseReport(req: Request, res: Response) {
  const { chapterId } = req.query as { chapterId?: string };
  ok(res, await reports.loadCourseReport(req.user!, param(req, "courseSlug"), chapterId));
}

// GET /api/v1/teach/courses/:courseSlug/diagnostics?classId=
export async function getCourseDiagnostics(req: Request, res: Response) {
  const { classId } = req.query as { classId?: string };
  ok(res, await diagnostics.loadCourseDiagnostics(req.user!, param(req, "courseSlug"), classId));
}

// GET /api/v1/teach/courses/:courseSlug/reports/export — CSV download, not the JSON envelope
export async function exportCourseReport(req: Request, res: Response) {
  const { filename, csv } = await reports.exportCourseReportCsv(req.user!, param(req, "courseSlug"));
  res.attachment(filename).type("text/csv; charset=utf-8").send(csv);
}

// GET /api/v1/teach/courses/:courseSlug/activity
export async function getCourseActivity(req: Request, res: Response) {
  ok(res, await reports.loadCourseActivity(req.user!, param(req, "courseSlug")));
}

// GET /api/v1/teach/review?courseId=
export async function getReviewQueue(req: Request, res: Response) {
  const { courseId, learnerId, organizationId } = req.query as { courseId?: string; learnerId?: string; organizationId?: string };
  ok(res, await reviews.loadReviewQueue(req.user!, courseId, learnerId, organizationId));
}

// GET /api/v1/teach/review/reviewed
export async function getReviewedAnswers(req: Request, res: Response) {
  const { courseId, learnerId, organizationId } = req.query as { courseId?: string; learnerId?: string; organizationId?: string };
  ok(res, await reviews.loadReviewedAnswers(req.user!, courseId, learnerId, organizationId));
}

// GET /api/v1/teach/review/:responseId
export async function getReviewDetail(req: Request, res: Response) {
  ok(res, await reviews.loadReviewDetail(req.user!, param(req, "responseId")));
}

// POST /api/v1/teach/review/:responseId
export async function submitReview(req: Request, res: Response) {
  await reviews.submitReview(req.user!, param(req, "responseId"), req.body as SubmitReviewBody);
  noContent(res);
}

// POST /api/v1/teach/review/:responseId/ai-draft
// POST /api/v1/teach/review/:responseId/archive
export async function archiveResponse(req: Request, res: Response) {
  await reviews.archiveResponse(req.user!, param(req, "responseId"));
  noContent(res);
}

// POST /api/v1/teach/review/:responseId/accept-ai-draft
export async function acceptAiDraft(req: Request, res: Response) {
  await reviews.acceptAiDraft(req.user!, param(req, "responseId"));
  noContent(res);
}

export async function generateAiReviewDraft(req: Request, res: Response) {
  ok(res, await reviews.generateAiReviewDraft(req.user!, param(req, "responseId")));
}

// GET /api/v1/teach/help/threads?courseId=&status=
// POST /api/v1/teach/enrollments/nudge
export async function nudgeMany(req: Request, res: Response) {
  ok(res, await enrollments.nudgeMany(req.user!, (req.body as { enrollmentIds: string[] }).enrollmentIds));
}

// POST /api/v1/teach/review/accept-ai-drafts
export async function acceptAiDrafts(req: Request, res: Response) {
  ok(res, await reviews.acceptAiDrafts(req.user!, (req.body as { responseIds: string[] }).responseIds));
}

// POST /api/v1/teach/help/threads/:threadId/ai-draft
export async function draftHelpReply(req: Request, res: Response) {
  ok(res, await helpReplyDraft.draftHelpReply(req.user!, param(req, "threadId")));
}

// GET and PUT /api/v1/teach/help/threads/:threadId/feedback
export async function getThreadFeedback(req: Request, res: Response) {
  ok(res, await feedback.loadThreadFeedback(req.user!, param(req, "threadId")));
}
export async function setThreadFeedback(req: Request, res: Response) {
  ok(res, await feedback.setThreadFeedback(req.user!, param(req, "threadId"), req.body as { scope: "COURSE" | "PLATFORM" | null; note?: string | null }));
}

// GET /api/v1/teach/ai-grading
export async function getAiGrading(req: Request, res: Response) {
  ok(res, await aiGrading.loadAiGrading(req.user!));
}

// PUT /api/v1/teach/ai-grading
export async function updateAiGrading(req: Request, res: Response) {
  ok(res, await aiGrading.updateAiGrading(req.user!, req.body as AiGradingBody));
}

// PUT /api/v1/teach/courses/bulk-settings
export async function updateCoursesInBulk(req: Request, res: Response) {
  ok(res, await aiGrading.updateCoursesInBulk(req.user!, req.body as BulkCourseSettingsBody));
}

// GET /api/v1/teach/feedback
export async function getFeedback(req: Request, res: Response) {
  ok(res, await feedback.loadFeedback(req.user!));
}

export async function getHelpInbox(req: Request, res: Response) {
  ok(res, await helpInbox.loadMentorHelpInbox(req.user!, req.query as HelpInboxQuery));
}

export async function importCourseZip(req: Request, res: Response) {
  created(res, await courseImport.importCourseZip(req.user!, req.body));
}

export async function previewCourseZipUpdate(req: Request, res: Response) {
  const { previewCourseZipUpdate } = await import("../services/teach/course-update.js");
  ok(res, await previewCourseZipUpdate(req.user!, String(req.params.courseId), req.body));
}

export async function approveCourseZipUpdate(req: Request, res: Response) {
  const { approveCourseZipUpdate } = await import("../services/teach/course-update.js");
  ok(res, await approveCourseZipUpdate(req.user!, String(req.params.courseId), req.body.previewId));
}

export async function publishCourseChapters(req: Request, res: Response) {
  await chapters.publishChapters(req.user!, { courseId: param(req, "courseId") });
  noContent(res);
}

export async function publishModuleChapters(req: Request, res: Response) {
  await chapters.publishChapters(req.user!, { moduleId: param(req, "moduleId") });
  noContent(res);
}

// GET /api/v1/teach/wallet
export async function getWallet(req: Request, res: Response) {
  const { getInstructorWallet } = await import("../services/financials/withdrawals.js");
  ok(res, { ...await getInstructorWallet(req.user!.id), withdrawalsEnabled: instructorWithdrawalsEnabled() });
}

// POST /api/v1/teach/wallet/withdraw
export async function requestWithdrawal(req: Request, res: Response) {
  const { requestInstructorWithdrawal } = await import("../services/financials/withdrawals.js");
  const { note } = req.body as { note: string };
  created(res, await requestInstructorWithdrawal(req.user!.id, note));
}

// GET /api/v1/teach/campaigns
export async function getCampaigns(req: Request, res: Response) {
  const { listInstructorCampaigns } = await import("../services/teach/campaigns.js");
  ok(res, await listInstructorCampaigns(req.user!));
}

// POST /api/v1/teach/campaigns/:campaignId/participate
export async function participateCampaign(req: Request, res: Response) {
  const { setInstructorCampaignParticipation } = await import("../services/teach/campaigns.js");
  const { courseIds } = req.body as { courseIds: string[] };
  ok(res, await setInstructorCampaignParticipation(req.user!, param(req, "campaignId"), courseIds));
}

export async function getCourseTransferOptions(req: Request, res: Response) {
  ok(res, await courseTransfer.loadCourseTransferOptions(req.user!, param(req, "courseId")));
}

export async function transferCourseToOrganization(req: Request, res: Response) {
  await courseTransfer.transferCourseToOrganization(req.user!, param(req, "courseId"), (req.body as typeof courseTransferOrganizationBody._output).organizationId);
  noContent(res);
}

export async function inviteCourseTransfer(req: Request, res: Response) {
  created(res, await courseTransfer.inviteCourseTransfer(req.user!, param(req, "courseId"), (req.body as typeof courseTransferEmailBody._output).email));
}

export async function revokeCourseTransfer(req: Request, res: Response) {
  await courseTransfer.revokeCourseTransfer(req.user!, param(req, "courseId"), param(req, "transferId"));
  noContent(res);
}

export async function acceptCourseTransfer(req: Request, res: Response) {
  ok(res, await courseTransfer.acceptCourseTransfer(req.user!, param(req, "token")));
}

// POST /api/v1/teach/messages
export async function sendMessages(req: Request, res: Response) {
  ok(res, await sendLearnerMessages(req.user!, req.body as { enrollmentIds: string[]; body: string; attachmentIds?: string[] }));
}

// POST /api/v1/teach/kudos
export async function giveKudos(req: Request, res: Response) {
  ok(res, await kudos.giveKudos(req.user!, req.body as { enrollmentIds: string[]; note?: string }));
}
