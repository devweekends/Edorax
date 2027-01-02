import { chargeInterview, refundUnusedInterview } from "./funding.js";
import { authorizeInterviewStart } from "./access.js";
import { buildAssignedInterviewRubric, buildCustomTopicRubric, readRubric } from "./evaluation.js";
import { loadAssignedInterviewForUser } from "../voice/assigned.js";
import { prisma } from "../../../db/prisma.js";
import type { AiInterviewSession, Prisma } from "../../../generated/prisma/index.js";
import { pairInterviewAnswers, type AttemptView, type StartAttempt } from "../../../shared/api/interviews.js";
import { AiInterviewTranscriptSchema } from "../../../shared/blocks/ai-interview/schema.js";
import type { SessionUser } from "../../../types/auth.js";
import { ConflictError, NotFoundError } from "../../../utils/errors.js";

const standaloneSourceWhere: Prisma.AiInterviewSessionWhereInput = {
  blockId: null,
  OR: [
    { trackId: { not: null } },
    { assignedInterviewId: { not: null } },
    { customTopic: { not: null } },
  ],
};

function matchesAttemptSource(row: AiInterviewSession, input: StartAttempt): boolean {
  if ("trackId" in input) return row.trackId === input.trackId;
  if ("assignedInterviewId" in input) return row.assignedInterviewId === input.assignedInterviewId;
  return row.customTopic === input.customTopic.trim();
}

export function deadline(row: AiInterviewSession) {
  return row.createdAt.getTime() + row.configuredDurationSeconds! * 1000;
}

export function attemptView(row: AiInterviewSession): AttemptView {
  return {
    id: row.id,
    trackId: row.trackId,
    assignedInterviewId: row.assignedInterviewId,
    customTopic: row.customTopic,
    status: row.status,
    reason: row.endReason,
    durationSeconds: row.configuredDurationSeconds!,
    inactivitySeconds: row.configuredInactivitySeconds!,
    expiresAt: deadline(row),
    serverTime: Date.now(),
    transcript: AiInterviewTranscriptSchema.parse(row.transcript),
  };
}

export async function ownedAttempt(userId: string, id: string) {
  const row = await prisma.aiInterviewSession.findFirst({ where: { userId, id, ...standaloneSourceWhere } });
  if (!row) throw new NotFoundError("Interview not found.");
  if (row.status === "ACTIVE" && deadline(row) <= Date.now()) {
    await closeAttempt(row, "Time expired", true);
    return prisma.aiInterviewSession.findUniqueOrThrow({ where: { id, userId } });
  }
  return row;
}

export async function closeAttempt(row: AiInterviewSession, reason: string, abandoned: boolean) {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const changed = await tx.aiInterviewSession.updateMany({
      where: { id: row.id, userId: row.userId, ...standaloneSourceWhere, status: "ACTIVE" },
      data: {
        status: abandoned ? "ABANDONED" : "FINISHED",
        finishedAt: now,
        cancelledAt: abandoned ? now : null,
        endReason: reason,
      },
    });
    if (changed.count && abandoned && !row.turnCount) {
      await refundUnusedInterview(tx, row.userId, row.id);
    }
    if (changed.count && !abandoned && row.turnCount > 0) {
      await tx.interviewReport.create({ data: { sessionId: row.id } });
    }
    return changed;
  });
}

export async function activeAttempt(userId: string) {
  const row = await prisma.aiInterviewSession.findFirst({
    where: { userId, requestId: { not: null }, status: "ACTIVE", ...standaloneSourceWhere },
    select: { id: true },
  });
  if (!row) return null;
  const attempt = await ownedAttempt(userId, row.id);
  return attempt.status === "ACTIVE" ? attempt : null;
}

async function resolveSessionUser(actor: string | SessionUser): Promise<Pick<SessionUser, "id" | "email" | "role">> {
  if (typeof actor !== "string") return actor;
  const user = await prisma.user.findUnique({
    where: { id: actor },
    select: { id: true, email: true, role: true },
  });
  if (!user) throw new NotFoundError("User not found.");
  return user;
}

export async function startAttempt(actor: string | SessionUser, input: StartAttempt) {
  const userId = typeof actor === "string" ? actor : actor.id;
  const { requestId } = input;
  const existing = await activeAttempt(userId);
  const retry = await prisma.aiInterviewSession.findUnique({ where: { userId_requestId: { userId, requestId } } });

  // Authorize mentor-assigned interview access before verifying credentials or starting.
  const assignedInterview = "assignedInterviewId" in input
    ? await loadAssignedInterviewForUser(await resolveSessionUser(actor), { id: input.assignedInterviewId })
    : null;

  let releaseReservation: (() => Promise<void>) | null = null;
  let cost: number | undefined;
  let created = false;
  if (!existing && !retry) {
    const auth = await authorizeInterviewStart(userId, assignedInterview, input.creditCost);
    cost = auth.creditCost;
    releaseReservation = auth.releaseReservation;
  }

  // Serialize starts per learner. The unique indexes also guard retries across workers.
  let row: AiInterviewSession;
  try {
    row = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      const previous = await tx.aiInterviewSession.findUnique({ where: { userId_requestId: { userId, requestId } } });
      if (previous) {
        if (!matchesAttemptSource(previous, input)) {
          throw new ConflictError("This request belongs to a different interview.");
        }
        return previous;
      }
      const current = await tx.aiInterviewSession.findFirst({
        where: { userId, status: "ACTIVE", requestId: { not: null }, ...standaloneSourceWhere },
      });
      if (current) {
        if (!matchesAttemptSource(current, input)) {
          throw new ConflictError("Finish your current interview first.");
        }
        return current;
      }

      if (!releaseReservation) throw new ConflictError("Interview state changed. Please try again.");
      const create = async (args: Prisma.AiInterviewSessionCreateArgs) => {
        const session = await tx.aiInterviewSession.create({ data: args.data });
        if (cost !== undefined) await chargeInterview(tx, userId, session.id, cost);
        created = true;
        return session;
      };
      if ("trackId" in input) {
        const track = await tx.interviewTrack.findFirst({
          where: { id: input.trackId, isActive: true },
          include: { topics: { orderBy: { sortOrder: "asc" } } },
        });
        if (!track) throw new NotFoundError("Interview track unavailable.");
        return create({
          data: {
            userId,
            trackId: input.trackId,
            requestId,
            voiceUntil: new Date(Date.now() + 30000),
            rubricVersion: track.rubricVersion,
            rubricSnapshot: readRubric(track),
          },
        });
      }

      if (assignedInterview) {
        const rubric = buildAssignedInterviewRubric(assignedInterview);
        return create({
          data: {
            userId,
            assignedInterviewId: assignedInterview.id,
            requestId,
            voiceUntil: new Date(Date.now() + 30000),
            rubricVersion: rubric.rubricVersion,
            rubricSnapshot: rubric,
          },
        });
      }

      const topic = "customTopic" in input ? input.customTopic.trim() : "";
      const rubric = buildCustomTopicRubric(topic);
      return create({
        data: {
          userId,
          customTopic: topic,
          requestId,
          voiceUntil: new Date(Date.now() + 30000),
          rubricVersion: rubric.rubricVersion,
          rubricSnapshot: rubric,
        },
      });
    });
  } catch (error) {
    if (releaseReservation) await releaseReservation();
    throw error;
  }
  if (!created && releaseReservation) await releaseReservation();
  return attemptView(row);
}

export async function endAttempt(userId: string, id: string, action: "submit" | "cancel") {
  const row = await ownedAttempt(userId, id);
  const reason = action === "cancel" ? "Cancelled by learner" : "Submitted";
  if (row.status === "ACTIVE") {
    if (action === "submit" && (!row.turnCount || !pairInterviewAnswers(attemptView(row).transcript).length)) {
      throw new ConflictError("Answer a question before submitting.");
    }
    await closeAttempt(row, reason, action === "cancel");
  }
  const saved = await ownedAttempt(userId, id);
  if (saved.endReason !== reason) throw new ConflictError("The interview has already ended.");
  return attemptView(saved);
}
