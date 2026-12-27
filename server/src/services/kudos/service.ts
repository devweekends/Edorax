import type { GiveKudosResult, KudosItem, KudosMilestone, LearnerKudosView } from "../../shared/api/kudos.js";
import { KUDOS_MANUAL_GAP_MINUTES } from "../../shared/api/kudos.js";
import { fillMessageTemplate, messageTemplate } from "../../shared/lib/message-templates.js";
import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { BadRequestError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import type { SessionUser } from "../../types/auth.js";
import { isMentorOfCourse } from "../auth/access-rules.js";
import { CONFIRMED_ENROLLMENT_WHERE } from "../enrollment/lifecycle.js";
import { appBaseUrl } from "../email/send.js";
import { escapeHtml, formatMessagePreview } from "../email/format.js";
import { openMessageThread } from "../help/messages.js";
import { hasOrganizationLearnerAccess } from "../teach/access.js";
import { appendMessage } from "../help/threads.js";
import { publish } from "../realtime/hub.js";
import { dispatchNotification, notify } from "../notifications/service.js";

// Kudos for learners. An instructor gives them in one click (with an optional note); Edorax gives
// them automatically on real milestones. Both reuse what exists: the kudos is a message in the
// learner's conversation with the course owner (so they can reply), and the learner hears about
// it through the notification service. A Kudos row records it for the dashboard, and its unique
// dedupeKey keeps automatic kudos to once per milestone per learner.

/** Per request; the web app sends larger selections in batches of this size. */
export const MAX_KUDOS_RECIPIENTS = 100;
const MANUAL_GAP_MS = KUDOS_MANUAL_GAP_MINUTES * 60 * 1000;

/** Put the kudos in the learner's conversation with the course owner. Returns the thread and message. */
async function postKudosMessage(input: { courseId: string; menteeId: string; authorId: string; ownerId: string; body: string; automated: boolean }) {
  // Automatic kudos post quietly: a closed conversation stays closed and out of the open queue.
  const { threadId, reopened } = await openMessageThread(input.courseId, input.menteeId, { reopen: !input.automated });
  const participants = [...new Set([input.menteeId, input.ownerId, input.authorId])];
  const message = await appendMessage(threadId, input.authorId, input.body, undefined, participants, [], { kudos: true, automated: input.automated });
  if (reopened) for (const participant of participants) publish(participant, "help-thread", { threadId, status: "OPEN" });
  return { threadId, messageId: message.id };
}

// --- From the instructor ------------------------------------------------------------------------

export async function giveKudos(user: SessionUser, input: { enrollmentIds: string[]; note?: string }): Promise<GiveKudosResult> {
  const ids = [...new Set(input.enrollmentIds)];
  if (ids.length === 0) throw new BadRequestError("Pick at least one learner.");
  if (ids.length > MAX_KUDOS_RECIPIENTS) throw new BadRequestError(`Give kudos to at most ${MAX_KUDOS_RECIPIENTS} learners at a time.`);
  const note = input.note?.trim() || null;

  const enrollments = await prisma.enrollment.findMany({
    where: { AND: [{ id: { in: ids } }, CONFIRMED_ENROLLMENT_WHERE] },
    select: { id: true, userId: true, courseId: true, user: { select: { name: true } }, course: { select: { title: true, slug: true, mentorId: true, organizationId: true } } },
  });
  const byId = new Map(enrollments.map((row) => [row.id, row]));
  const since = new Date(Date.now() - MANUAL_GAP_MS);
  const recent = new Set(
    (
      await prisma.kudos.findMany({
        where: { senderId: user.id, source: "MANUAL", enrollmentId: { in: ids }, createdAt: { gte: since } },
        select: { enrollmentId: true },
      })
    ).map((row) => row.enrollmentId),
  );

  const result: GiveKudosResult = { given: [], skipped: [], failed: [] };
  const sender = user.name?.trim() || "Your instructor";
  for (const id of ids) {
    const enrollment = byId.get(id);
    if (!enrollment?.userId) {
      result.skipped.push({ enrollmentId: id, reason: "not_found" });
      continue;
    }
    if (!isMentorOfCourse(user.id, user.role, enrollment.course) && !(await hasOrganizationLearnerAccess(user.id, enrollment.courseId, enrollment.userId))) {
      result.skipped.push({ enrollmentId: id, reason: "not_your_course" });
      continue;
    }
    if (enrollment.userId === user.id) {
      result.skipped.push({ enrollmentId: id, reason: "yourself" });
      continue;
    }
    if (recent.has(id)) {
      result.skipped.push({ enrollmentId: id, reason: "too_soon" });
      continue;
    }

    // Claim this kudos first: the unique key per instructor, learner and ten-minute window means a
    // double click or two tabs at once give one kudos, not two.
    const claimKey = `manual:${user.id}:${id}:${Math.floor(Date.now() / MANUAL_GAP_MS)}`;
    const context = { learnerName: enrollment.user?.name ?? null, courseTitle: enrollment.course.title };
    const body = fillMessageTemplate(note ?? messageTemplate("kudos").text, context).slice(0, 4000);
    const claimed = await prisma.kudos.createMany({
      data: [
        {
          recipientId: enrollment.userId,
          senderId: user.id,
          courseId: enrollment.courseId,
          enrollmentId: enrollment.id,
          source: "MANUAL",
          milestone: "manual",
          title: `Kudos from ${sender}`,
          body,
          dedupeKey: claimKey,
        },
      ],
      skipDuplicates: true,
    });
    if (claimed.count === 0) {
      result.skipped.push({ enrollmentId: id, reason: "too_soon" });
      continue;
    }
    const kudos = await prisma.kudos.findUniqueOrThrow({ where: { dedupeKey: claimKey }, select: { id: true } });
    let threadId: string;
    try {
      const posted = await postKudosMessage({
        courseId: enrollment.courseId,
        menteeId: enrollment.userId,
        authorId: user.id,
        ownerId: enrollment.course.mentorId,
        body,
        automated: false,
      });
      threadId = posted.threadId;
      await prisma.kudos.update({ where: { id: kudos.id }, data: { threadId: posted.threadId, messageId: posted.messageId } });
    } catch (error) {
      // Nothing reached the learner: release the claim so it can be sent again.
      await prisma.kudos.delete({ where: { id: kudos.id } }).catch(() => undefined);
      logger.error({ err: error, enrollmentId: id }, "[kudos] could not give kudos");
      result.failed.push({ enrollmentId: id });
      continue;
    }
    const path = `/my-questions/${threadId}`;
    const learnerId = enrollment.userId;
    await dispatchNotification(() =>
      notify({
        type: "kudos.received",
        recipients: [{ userId: learnerId }],
        dedupeKey: `kudos:${kudos.id}`,
        title: `${sender} sent you kudos`,
        body: `${enrollment.course.title}: ${formatMessagePreview(body, 140)}`,
        url: path,
        courseId: enrollment.courseId,
        email: ({ name }) => ({
          subject: `Kudos from ${sender} · ${enrollment.course.title}`,
          html: `<p>Hi ${escapeHtml(name ?? "there")},</p>
<p>${escapeHtml(sender)} sent you kudos for your work in <strong>${escapeHtml(enrollment.course.title)}</strong>:</p>
<blockquote>${escapeHtml(body)}</blockquote>
<p><a href="${appBaseUrl()}${path}">Read it and reply</a></p>`,
          text: `${sender} sent you kudos for your work in ${enrollment.course.title}:\n\n${body}\n\nReply: ${appBaseUrl()}${path}`,
        }),
      }),
    );
    result.given.push({ enrollmentId: id, kudosId: kudos.id, threadId });
  }
  return result;
}

// --- Automatic, on milestones ---------------------------------------------------------------------

export type MilestoneKudosInput = {
  userId: string;
  milestone: Exclude<KudosMilestone, "manual">;
  /** What makes this milestone unique for the learner: an enrollment, a module, a block, a streak length. */
  key: string;
  courseId?: string | null;
  enrollmentId?: string | null;
  title: string;
  body: string;
};

/**
 * Gives automatic kudos once. Returns false when this learner already had kudos for this
 * milestone (or automatic kudos are switched off with KUDOS_AUTO=false).
 */
export async function awardMilestoneKudos(input: MilestoneKudosInput): Promise<boolean> {
  if (!env.KUDOS_AUTO) return false;
  const dedupeKey = `auto:${input.milestone}:${input.userId}:${input.key}`;
  const { count } = await prisma.kudos.createMany({
    data: [
      {
        recipientId: input.userId,
        courseId: input.courseId ?? null,
        enrollmentId: input.enrollmentId ?? null,
        source: "AUTO",
        milestone: input.milestone,
        title: input.title,
        body: input.body,
        dedupeKey,
      },
    ],
    skipDuplicates: true,
  });
  if (count === 0) return false;
  const kudos = await prisma.kudos.findUniqueOrThrow({ where: { dedupeKey }, select: { id: true } });

  let threadId: string | null = null;
  if (input.courseId) {
    const course = await prisma.course.findUnique({ where: { id: input.courseId }, select: { mentorId: true } });
    // Someone working through their own course gets the notification, not a message to themselves.
    if (course && course.mentorId !== input.userId) {
      const posted = await postKudosMessage({
        courseId: input.courseId,
        menteeId: input.userId,
        authorId: course.mentorId,
        ownerId: course.mentorId,
        body: input.body,
        automated: true,
      }).catch(async (error: unknown) => {
        // Nothing reached the learner: release the key so the milestone can still give kudos later.
        await prisma.kudos.delete({ where: { id: kudos.id } }).catch(() => undefined);
        throw error;
      });
      threadId = posted.threadId;
      await prisma.kudos.update({ where: { id: kudos.id }, data: { threadId: posted.threadId, messageId: posted.messageId, senderId: course.mentorId } });
    }
  }

  await dispatchNotification(() => notify({
    type: "kudos.milestone",
    recipients: [{ userId: input.userId }],
    dedupeKey: `kudos:${kudos.id}`,
    title: input.title,
    body: formatMessagePreview(input.body, 160),
    url: threadId ? `/my-questions/${threadId}` : "/dashboard",
    courseId: input.courseId ?? null,
  }));
  return true;
}

/** Runs milestone kudos without failing the caller: the learner's own action already succeeded. */
export function queueMilestoneKudos(task: () => Promise<unknown>, delayMs = 0): void {
  const run = () => {
    task().catch((error) => logger.warn({ err: error }, "[kudos] milestone kudos failed"));
  };
  if (delayMs > 0) setTimeout(run, delayMs);
  else void Promise.resolve().then(run);
}

// --- Learner view ---------------------------------------------------------------------------------

const KUDOS_LIST_LIMIT = 10;

export async function loadLearnerKudos(userId: string): Promise<LearnerKudosView> {
  const [rows, unseen, total] = await Promise.all([
    prisma.kudos.findMany({
      where: { recipientId: userId },
      orderBy: { createdAt: "desc" },
      take: KUDOS_LIST_LIMIT,
      select: {
        id: true,
        source: true,
        milestone: true,
        title: true,
        body: true,
        threadId: true,
        createdAt: true,
        seenAt: true,
        course: { select: { slug: true, title: true } },
        sender: { select: { name: true } },
      },
    }),
    prisma.kudos.count({ where: { recipientId: userId, seenAt: null } }),
    prisma.kudos.count({ where: { recipientId: userId } }),
  ]);
  const items: KudosItem[] = rows.map((row) => ({
    id: row.id,
    source: row.source,
    milestone: row.milestone as KudosMilestone,
    title: row.title,
    body: row.body,
    course: row.course,
    senderName: row.sender?.name ?? null,
    threadId: row.threadId,
    createdAt: row.createdAt.toISOString(),
    seenAt: row.seenAt?.toISOString() ?? null,
  }));
  return { items, unseen, total };
}

export async function markLearnerKudosSeen(userId: string): Promise<{ unseen: number }> {
  await prisma.kudos.updateMany({ where: { recipientId: userId, seenAt: null }, data: { seenAt: new Date() } });
  return { unseen: 0 };
}
