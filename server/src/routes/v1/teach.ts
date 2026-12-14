import { requireInstructorWithdrawals } from "../../middlewares/instructor-withdrawals.js";
import { loadCoursesOverview } from "../../services/teach/courses-overview.js";
import { raw, Router } from "express";
import { ok } from "../../utils/responses.js";
import { loadTeachCourseScoreReport } from "../../services/courses/score-reports.js";
import * as teach from "../../controllers/teach.js";
import * as audiobooks from "../../controllers/audiobooks.js";
import * as media from "../../controllers/course-media.js";
import * as integrity from "../../controllers/integrity.js";
import { authenticate } from "../../middlewares/authenticate.js";
import aiBuilderRoutes from "./teach-ai-builder.js";
import { requireInstructor } from "../../middlewares/require-instructor.js";
import { requireVerified } from "../../middlewares/require-verified.js";
import { requireZipImport } from "../../middlewares/require-zip-import.js";
import {
  validate,
  validateBody,
  validateParams,
} from "../../middlewares/validate.js";
import {
  announcementDraftBody,
  announcementSendBody,
  assignByEmailsBody,
  courseCertificateTemplateBody,
  approveCourseZipUpdateBody,
  campaignIdParams,
  chapterDraftBody,
  courseInstructorInviteBody,
  courseTransferOrganizationBody,
  courseTransferEmailBody,
  courseTransferParams,
  courseTransferTokenParams,
  courseInstructorInviteParams,
  courseInstructorMemberParams,
  courseInstructorPendingInviteParams,
  chapterSettingsBody,
  courseIdParams,
  courseCouponParams,
  courseSettingsBody,
  courseSlugParams,
  createInstructorCouponBody,
  instructorCouponActiveBody,
  createChapterBody,
  createCourseBody,
  createModuleBody,
  deleteCourseBody,
  enrollmentIdParams,
  learnerUserIdParams,
  helpInboxQuery,
  nudgeManyBody,
  sendLearnerMessagesBody,
  giveKudosBody,
  acceptAiDraftsBody,
  aiGradingBody,
  bulkCourseSettingsBody,
  threadIdParams,
  threadFeedbackBody,
  inviteParams,
  menteeParams,
  moduleIdParams,
  moveBody,
  participateCampaignBody,
  renameModuleBody,
  removeChapterBody,
  reportsQuery,
  diagnosticsQuery,
  requestWithdrawalBody,
  responseIdParams,
  reviewQueueQuery,
  submitReviewBody,
  unpublishCourseBody,
} from "../../validations/teach.js";
import {
  audiobookIdParams,
  audiobookTrackParams,
  createAudiobookBody,
  renameTrackBody,
  reorderTracksBody,
  updateAudiobookBody,
  uploadTrackQuery,
} from "../../validations/audiobooks.js";
import {
  attemptParams,
  chapterIdParams,
  courseIntegrityBody,
  integrityReviewBody,
} from "../../validations/integrity.js";

// Instructor workspace. Ownership of each course is checked in the services;
// this router only guarantees a verified instructor is calling.
const router = Router();

router.use(authenticate, requireVerified, requireInstructor);

// AI course builder: forwards a fixed set of calls to the course engine (see teach-ai-builder.ts).
router.use("/ai-builder", aiBuilderRoutes);

router.get("/workspace", teach.getWorkspace);
router.get("/dashboard", teach.getDashboard);
router.get("/wallet", teach.getWallet);
router.post("/wallet/withdraw", requireInstructorWithdrawals, validateBody(requestWithdrawalBody), teach.requestWithdrawal);
router.get("/campaigns", teach.getCampaigns);
router.post("/campaigns/:campaignId/participate", validate({ params: campaignIdParams, body: participateCampaignBody }), teach.participateCampaign);




router.get("/audiobooks", audiobooks.teachList);
router.post("/audiobooks", validateBody(createAudiobookBody), audiobooks.teachCreate);
router.get("/audiobooks/:audiobookId", validateParams(audiobookIdParams), audiobooks.teachGet);
router.patch("/audiobooks/:audiobookId", validate({ params: audiobookIdParams, body: updateAudiobookBody }), audiobooks.teachUpdate);
router.delete("/audiobooks/:audiobookId", validateParams(audiobookIdParams), audiobooks.teachDelete);
router.post("/audiobooks/:audiobookId/publish", validateParams(audiobookIdParams), audiobooks.teachPublish);
router.post("/audiobooks/:audiobookId/unpublish", validateParams(audiobookIdParams), audiobooks.teachUnpublish);
router.post("/audiobooks/:audiobookId/tracks", validate({ params: audiobookIdParams, query: uploadTrackQuery }), raw({ type: ["audio/mpeg", "audio/mp3"], limit: "50mb" }), audiobooks.teachAddTrack);
router.put("/audiobooks/:audiobookId/tracks/order", validate({ params: audiobookIdParams, body: reorderTracksBody }), audiobooks.teachReorderTracks);
router.patch("/audiobooks/:audiobookId/tracks/:trackId", validate({ params: audiobookTrackParams, body: renameTrackBody }), audiobooks.teachRenameTrack);
router.delete("/audiobooks/:audiobookId/tracks/:trackId", validateParams(audiobookTrackParams), audiobooks.teachRemoveTrack);

router.get("/courses", teach.listCourses);
// Every course with learner numbers and the private 1 to 10 scores, for the Courses overview page.
router.get("/courses/overview", async (req, res) => {
  ok(res, await loadCoursesOverview(req.user!));
});
router.post(
  "/courses/import",
  requireZipImport,
  raw({ type: "application/zip", limit: "5mb" }),
  teach.importCourseZip,
);
router.post(
  "/courses/:courseId/import/preview",
  requireZipImport,
  validateParams(courseIdParams),
  raw({ type: "application/zip", limit: "5mb" }),
  teach.previewCourseZipUpdate,
);
router.post(
  "/courses/:courseId/import/approve",
  requireZipImport,
  validate({ params: courseIdParams, body: approveCourseZipUpdateBody }),
  teach.approveCourseZipUpdate,
);
router.post("/courses", validateBody(createCourseBody), teach.createCourse);
router.put("/courses/bulk-settings", validate({ body: bulkCourseSettingsBody }), teach.updateCoursesInBulk);
router.get("/courses/:courseSlug/builder", validateParams(courseSlugParams), teach.getCourseBuilder);
router.get("/courses/:courseSlug/settings", validateParams(courseSlugParams), teach.getCourseSettings);
router.get("/courses/:courseSlug/coupons", validateParams(courseSlugParams), teach.listCourseCoupons);
router.post("/courses/:courseId/coupons", validate({ params: courseIdParams, body: createInstructorCouponBody }), teach.createCourseCoupon);
router.patch("/courses/:courseId/coupons/:couponId", validate({ params: courseCouponParams, body: instructorCouponActiveBody }), teach.setCourseCouponActive);
router.get("/courses/:courseSlug/preview", validateParams(courseSlugParams), teach.getCourseDraftPreview);
router.get("/courses/:courseSlug/team", validateParams(courseSlugParams), teach.getCourseTeam);
router.get("/courses/:courseId/announcements", validateParams(courseIdParams), teach.listAnnouncements);
router.post("/courses/:courseId/announcements/preview", validate({ params: courseIdParams, body: announcementDraftBody }), teach.previewAnnouncement);
router.post("/courses/:courseId/announcements/test", validate({ params: courseIdParams, body: announcementDraftBody }), teach.sendTestAnnouncement);
router.post("/courses/:courseId/announcements", validate({ params: courseIdParams, body: announcementSendBody }), teach.sendAnnouncement);
router.post("/courses/:courseId/media/:purpose", raw({ type: "image/*", limit: "8mb" }), media.upload);
router.post("/courses/:courseId/instructor-invites", validate({ params: courseIdParams, body: courseInstructorInviteBody }), teach.inviteCourseInstructor);
router.get("/courses/:courseId/transfer", validateParams(courseIdParams), teach.getCourseTransferOptions);
router.post("/courses/:courseId/transfer/organization", validate({ params: courseIdParams, body: courseTransferOrganizationBody }), teach.transferCourseToOrganization);
router.post("/courses/:courseId/transfer/email", validate({ params: courseIdParams, body: courseTransferEmailBody }), teach.inviteCourseTransfer);
router.delete("/courses/:courseId/transfer/:transferId", validateParams(courseTransferParams), teach.revokeCourseTransfer);
router.post("/course-transfers/:token/accept", validateParams(courseTransferTokenParams), teach.acceptCourseTransfer);
router.post("/instructor-invites/:token/accept", validateParams(courseInstructorInviteParams), teach.acceptCourseInstructorInvite);
router.delete("/courses/:courseId/instructors/:userId", validateParams(courseInstructorMemberParams), teach.removeCourseInstructor);
router.delete("/courses/:courseId/instructor-invites/:inviteId", validateParams(courseInstructorPendingInviteParams), teach.revokeCourseInstructorInvite);
router.patch("/courses/:courseId/settings", validate({ params: courseIdParams, body: courseSettingsBody }), teach.updateCourseSettings);
router.put("/courses/:courseId/certificate-template", validate({ params: courseIdParams, body: courseCertificateTemplateBody }), teach.setCourseCertificateTemplate);
router.put("/courses/:courseId/integrity", validate({ params: courseIdParams, body: courseIntegrityBody }), integrity.updateCourseSettings);
router.post("/courses/:courseId/chapters/publish", validateParams(courseIdParams), teach.publishCourseChapters);
router.post("/modules/:moduleId/chapters/publish", validateParams(moduleIdParams), teach.publishModuleChapters);
router.post("/courses/:courseId/publish", validateParams(courseIdParams), teach.publishCourse);
router.post("/courses/:courseId/unpublish", validate({ params: courseIdParams, body: unpublishCourseBody }), teach.unpublishCourse);
router.post("/courses/:courseId/restore", validateParams(courseIdParams), teach.restoreCourse);
router.delete("/courses/:courseId", validate({ params: courseIdParams, body: deleteCourseBody }), teach.deleteCourse);

router.post("/courses/:courseId/modules", validate({ params: courseIdParams, body: createModuleBody }), teach.createModule);
router.patch("/modules/:moduleId", validate({ params: moduleIdParams, body: renameModuleBody }), teach.renameModule);
router.post("/modules/:moduleId/move", validate({ params: moduleIdParams, body: moveBody }), teach.moveModule);

router.post("/courses/:courseId/chapters", validate({ params: courseIdParams, body: createChapterBody }), teach.createChapter);
router.post("/chapters/:chapterId/move", validate({ params: chapterIdParams, body: moveBody }), teach.moveChapter);
router.get("/chapters/:chapterId/editor", validateParams(chapterIdParams), teach.getChapterEditor);
router.patch("/chapters/:chapterId/settings", validate({ params: chapterIdParams, body: chapterSettingsBody }), teach.updateChapterSettings);
router.put("/chapters/:chapterId/draft", validate({ params: chapterIdParams, body: chapterDraftBody }), teach.saveChapterDraft);
router.post("/chapters/:chapterId/publish", validateParams(chapterIdParams), teach.publishChapter);
router.delete("/chapters/:chapterId", validate({ params: chapterIdParams, body: removeChapterBody }), teach.removeChapter);

router.get("/mentees", teach.listAllMentees);
router.get("/learners/:userId/monitor", validateParams(learnerUserIdParams), teach.getLearnerMonitor);
router.get("/courses/:courseSlug/mentees", validateParams(courseSlugParams), teach.listMentees);
router.get("/courses/:courseSlug/mentees/:enrollmentId", validateParams(menteeParams), teach.getMenteeEvaluation);
router.get("/courses/:courseSlug/mentees/:enrollmentId/integrity", validateParams(menteeParams), integrity.menteeIntegrity);
router.get("/courses/:courseSlug/integrity/overview", validateParams(courseSlugParams), integrity.integrityOverview);
router.post("/courses/:courseId/invites/assign", validate({ params: courseIdParams, body: assignByEmailsBody }), teach.assignByEmails);
router.post("/courses/:courseId/invites/link", validateParams(courseIdParams), teach.createInviteLink);
router.delete("/courses/:courseId/invites/:inviteId", validateParams(inviteParams), teach.revokeInvite);
router.post("/enrollments/nudge", validate({ body: nudgeManyBody }), teach.nudgeMany);
// One private message to each learner, in their conversation with you.
router.post("/messages", validate({ body: sendLearnerMessagesBody }), teach.sendMessages);
// One-click kudos with an optional note, to one learner or many.
router.post("/kudos", validate({ body: giveKudosBody }), teach.giveKudos);
router.post("/enrollments/:enrollmentId/nudge", validateParams(enrollmentIdParams), teach.nudgeMentee);
router.post("/enrollments/:enrollmentId/repair-progress", validateParams(enrollmentIdParams), teach.repairProgress);

router.get("/courses/:courseSlug/reports", validate({ params: courseSlugParams, query: reportsQuery }), teach.getCourseReport);
router.get("/courses/:courseSlug/diagnostics", validate({ params: courseSlugParams, query: diagnosticsQuery }), teach.getCourseDiagnostics);
router.get("/courses/:courseSlug/reports/export", validateParams(courseSlugParams), teach.exportCourseReport);
router.get("/courses/:courseSlug/activity", validateParams(courseSlugParams), teach.getCourseActivity);
// What learners privately scored: the course, each chapter and the written reasons.
router.get("/courses/:courseSlug/scores", validateParams(courseSlugParams), async (req, res) => {
  ok(res, await loadTeachCourseScoreReport(req.user!, req.params.courseSlug as string));
});

router.get("/review", validate({ query: reviewQueueQuery }), teach.getReviewQueue);
router.get("/review/reviewed", validate({ query: reviewQueueQuery }), teach.getReviewedAnswers);
router.post("/review/accept-ai-drafts", validate({ body: acceptAiDraftsBody }), teach.acceptAiDrafts);
router.get("/review/:responseId", validateParams(responseIdParams), teach.getReviewDetail);
router.post("/review/:responseId", validate({ params: responseIdParams, body: submitReviewBody }), teach.submitReview);
router.post("/review/:responseId/ai-draft", validateParams(responseIdParams), teach.generateAiReviewDraft);
router.post("/review/:responseId/accept-ai-draft", validateParams(responseIdParams), teach.acceptAiDraft);
router.post("/review/:responseId/archive", validateParams(responseIdParams), teach.archiveResponse);

router.get("/integrity/attempts/:attemptId", validateParams(attemptParams), integrity.attemptDetail);
router.put("/integrity/attempts/:attemptId/review", validate({ params: attemptParams, body: integrityReviewBody }), integrity.reviewAttempt);
router.get("/courses/:courseId/integrity/flagged", validateParams(courseIdParams), integrity.flaggedAttempts);
router.get("/chapters/:chapterId/integrity/similarity", validateParams(chapterIdParams), integrity.similarAnswers);
router.get("/chapters/:chapterId/integrity/answers", validateParams(chapterIdParams), integrity.writtenAnswers);

router.get("/help/threads", validate({ query: helpInboxQuery }), teach.getHelpInbox);
router.post("/help/threads/:threadId/ai-draft", validateParams(threadIdParams), teach.draftHelpReply);
router.get("/help/threads/:threadId/feedback", validateParams(threadIdParams), teach.getThreadFeedback);
router.put("/help/threads/:threadId/feedback", validate({ params: threadIdParams, body: threadFeedbackBody }), teach.setThreadFeedback);
router.get("/feedback", teach.getFeedback);
router.get("/ai-grading", teach.getAiGrading);
router.put("/ai-grading", validate({ body: aiGradingBody }), teach.updateAiGrading);

export default router;
