import type { SendLearnerMessagesResult } from "../../shared/api/teach.js";
import { fillMessageTemplate } from "../../shared/lib/message-templates.js";
import { prisma } from "../../db/prisma.js";
import { BadRequestError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import type { SessionUser } from "../../types/auth.js";
import { isMentorOfCourse } from "../auth/access-rules.js";
import { CONFIRMED_ENROLLMENT_WHERE } from "../enrollment/lifecycle.js";
import { notifyMenteeHelpReply } from "../notifications/events.js";
import { dispatchNotification } from "../notifications/service.js";
import { publish } from "../realtime/hub.js";
import { assertAttachable } from "./attachments.js";
import { hasOrganizationLearnerAccess } from "../teach/access.js";
import { appendMessage } from "./threads.js";

// Instructor-started conversations. "Message this learner" opens (or reuses) one MESSAGE thread per
// course and learner, so the learner sees one ongoing chat with their instructor in their inbox and
// can reply there. Sending to many learners writes one private message to each, never a group chat,
// with {name} and {course} filled in for each person. One learner failing never stops the others:
// it is reported as failed, so a retry can send to just those.

/** Per request; the web app sends larger selections in batches of this size. */
export const MAX_MESSAGE_RECIPIENTS = 100;

export type MessageRecipientThread = { threadId: string; reopened: boolean };

/**
 * The learner's MESSAGE thread for a course. Two sends at the same moment get the same thread: the
 * find-or-create runs under a transaction lock keyed on the course and learner. A resolved thread
 * opens again unless `reopen` is false (automatic kudos post quietly into a closed conversation).
 */
export async function openMessageThread(courseId: string, menteeId: string, options: { reopen?: boolean } = {}): Promise<MessageRecipientThread> {
  const reopen = options.reopen ?? true;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`help-message:${courseId}:${menteeId}`}, 0))`;
    const existing = await tx.helpThread.findFirst({
      where: { courseId, menteeId, kind: "MESSAGE" },
      orderBy: { updatedAt: "desc" },
      select: { id: true, status: true },
    });
    if (!existing) {
      const created = await tx.helpThread.create({ data: { courseId, menteeId, kind: "MESSAGE", status: "OPEN" }, select: { id: true } });
      return { threadId: created.id, reopened: false };
    }
    if (existing.status === "RESOLVED" && reopen) {
      await tx.helpThread.update({ where: { id: existing.id }, data: { status: "OPEN", resolvedAt: null } });
      return { threadId: existing.id, reopened: true };
    }
    return { threadId: existing.id, reopened: false };
  });
}

export async function sendLearnerMessages(
  user: SessionUser,
  input: { enrollmentIds: string[]; body: string; attachmentIds?: string[] },
): Promise<SendLearnerMessagesResult> {
  const ids = [...new Set(input.enrollmentIds)];
  if (ids.length === 0) throw new BadRequestError("Pick at least one learner.");
  if (ids.length > MAX_MESSAGE_RECIPIENTS) throw new BadRequestError(`Send to at most ${MAX_MESSAGE_RECIPIENTS} learners at a time.`);
  const template = input.body.trim();
  if (!template) throw new BadRequestError("Write a message first.");
  // A screenshot belongs to one message, so it can only go to one learner.
  if ((input.attachmentIds?.length ?? 0) > 0 && ids.length > 1) throw new BadRequestError("Attach screenshots when you message one learner.");
  const attachable = await assertAttachable(user, input.attachmentIds);

  // Only confirmed enrollments: a refunded or revoked enrollment is no longer this course's learner.
  const enrollments = await prisma.enrollment.findMany({
    where: { AND: [{ id: { in: ids } }, CONFIRMED_ENROLLMENT_WHERE] },
    select: {
      id: true,
      userId: true,
      courseId: true,
      user: { select: { name: true, email: true } },
      course: { select: { title: true, mentorId: true, organizationId: true } },
    },
  });
  const byId = new Map(enrollments.map((row) => [row.id, row]));

  const result: SendLearnerMessagesResult = { sent: [], skipped: [], failed: [] };
  for (const id of ids) {
    const enrollment = byId.get(id);
    if (!enrollment || !enrollment.userId) {
      result.skipped.push({ enrollmentId: id, reason: "not_found" });
      continue;
    }
    // The course owner (or an admin) is the other side of every learner conversation.
    if (!isMentorOfCourse(user.id, user.role, enrollment.course) && !(await hasOrganizationLearnerAccess(user.id, enrollment.courseId, enrollment.userId))) {
      result.skipped.push({ enrollmentId: id, reason: "not_your_course" });
      continue;
    }
    if (enrollment.userId === user.id) {
      result.skipped.push({ enrollmentId: id, reason: "yourself" });
      continue;
    }
    try {
      const body = fillMessageTemplate(template, { learnerName: enrollment.user?.name ?? null, courseTitle: enrollment.course.title }).slice(0, 4000);
      const { threadId, reopened } = await openMessageThread(enrollment.courseId, enrollment.userId);
      const participants = [...new Set([enrollment.userId, enrollment.course.mentorId, user.id])];
      const message = await appendMessage(threadId, user.id, body, undefined, participants, attachable);
      if (reopened) for (const participant of participants) publish(participant, "help-thread", { threadId, status: "OPEN" });
      await dispatchNotification(() => notifyMenteeHelpReply({ threadId, messageId: message.id, body, mentorName: user.name }));
      result.sent.push({ enrollmentId: id, threadId });
    } catch (error) {
      logger.error({ err: error, enrollmentId: id }, "[messages] could not message a learner");
      result.failed.push({ enrollmentId: id });
    }
  }
  return result;
}
