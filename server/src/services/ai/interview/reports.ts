import { randomUUID } from "node:crypto";
import { prisma } from "../../../db/prisma.js";
import { interviewReport, reportContent, type InterviewReportView } from "../../../shared/api/interview-report.js";
import { AppError, ConflictError, NotFoundError } from "../../../utils/errors.js";
import { evaluateInterview, readRubric } from "./evaluation.js";
import { scoreInterview } from "./scoring.js";

const eligible = {
  blockId: null,
  OR: [
    { trackId: { not: null } },
    { assignedInterviewId: { not: null } },
    { customTopic: { not: null } },
  ],
  status: "FINISHED" as const,
  cancelledAt: null,
  endReason: "Submitted",
  finishedAt: { not: null },
  turnCount: { gt: 0 },
};

export async function latestReportAttemptId(userId: string) {
  const latest = await prisma.aiInterviewSession.findFirst({
    where: { userId, ...eligible },
    orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  return latest?.id ?? null;
}

export async function getReport(userId: string, sessionId: string): Promise<InterviewReportView> {
  const row = await prisma.aiInterviewSession.findFirst({
    where: { id: sessionId, userId, ...eligible },
    select: { report: true },
  });
  if (!row) throw new NotFoundError("No submitted interview found.", "INTERVIEW_NOT_SUBMITTED");
  const r = row.report;
  if (!r) return { status: "NOT_REQUESTED" };
  if (r.status === "READY") {
    return interviewReport.parse({ status: "READY", report: {
      ...reportContent.parse(r.result), overallScore: r.overallScore, scoringVersion: r.scoringVersion,
      rubricVersion: r.rubricVersion, evaluatedAt: r.evaluatedAt?.toISOString(),
    } });
  }
  if (r.status === "FAILED") return interviewReport.parse({ status: r.status, error: r.errorCode });
  return { status: r.status };
}

// GET never spends provider quota. An explicit retry also supports eligible pre-migration attempts.
export async function requestReport(userId: string, sessionId: string) {
  const current = await getReport(userId, sessionId);
  if (current.status === "NOT_REQUESTED") {
    await prisma.interviewReport.createMany({ data: [{ sessionId }], skipDuplicates: true });
  } else if (current.status === "FAILED") {
    await prisma.interviewReport.updateMany({
      where: { sessionId, status: "FAILED", session: { userId, ...eligible } },
      data: { status: "PENDING", errorCode: null },
    });
  } else return current;
  return getReport(userId, sessionId);
}

function publicFailure(error: unknown) {
  if (error instanceof AppError) {
    if (["AI_KEY_INVALID", "AI_KEY_REQUIRED"].includes(error.code)) return "KEY";
    if (["AI_RATE_LIMITED", "AI_OUT_OF_CREDIT"].includes(error.code)) return "QUOTA";
    if (error.code === "RUBRIC_UNAVAILABLE") return "RUBRIC";
  }
  return "EVALUATION";
}

export async function processNextReport() {
  // Recover a dead worker without automatically billing the learner again.
  await prisma.interviewReport.updateMany({
    where: { status: "EVALUATING", updatedAt: { lt: new Date(Date.now() - 180000) } },
    data: { status: "FAILED", runId: null, errorCode: "EVALUATION" },
  });
  const next = await prisma.interviewReport.findFirst({
    where: { status: "PENDING", session: eligible },
    orderBy: { updatedAt: "asc" }, select: { sessionId: true },
  });
  if (!next) return;
  const { sessionId } = next;
  const runId = randomUUID();
  const claim = await prisma.interviewReport.updateMany({
    where: { sessionId, status: "PENDING", session: eligible }, data: { status: "EVALUATING", runId },
  });
  if (!claim.count) return;
  const where = { sessionId, runId, status: "EVALUATING" as const };
  try {
    const row = await prisma.aiInterviewSession.findFirstOrThrow({
      where: { id: sessionId, ...eligible },
      include: { track: { include: { topics: { orderBy: { sortOrder: "asc" } } } } },
    });
    const rubric = readRubric(row.rubricSnapshot ?? row.track);
    if (row.rubricVersion !== rubric.rubricVersion) {
      throw new ConflictError("This rubric version is unavailable.", "RUBRIC_UNAVAILABLE");
    }
    const review = await evaluateInterview(row.userId, row.transcript, rubric, {
      assignedInterviewId: row.assignedInterviewId,
      sessionId: row.id,
    });
    const scores = scoreInterview(review, rubric);
    const durationSeconds = row.configuredDurationSeconds!;
    const elapsedSeconds = Math.min(durationSeconds,
      Math.max(0, Math.round((row.finishedAt!.getTime() - row.createdAt.getTime()) / 1000)));
    const result = reportContent.parse({
      track: rubric.name, durationSeconds, elapsedSeconds, coveredWeight: scores.coveredWeight,
      summary: review.summary, strengths: review.strengths, weaknesses: review.weaknesses, nextSteps: review.nextSteps,
      topics: scores.topics.map(({ slug, name, score, count, weak }) => ({ slug, name, score, count, weak })),
      answers: scores.answers.map(({ answer, question, response, topic, feedback, improvement, score }) =>
        ({ answer, question, response, topic, feedback, improvement, score })),
    });
    await prisma.interviewReport.updateMany({
      where: { ...where, session: eligible },
      data: { status: "READY", runId: null, result, model: review.model, evaluatedAt: new Date(),
        scoringVersion: scores.scoringVersion, rubricVersion: scores.rubricVersion, overallScore: scores.overallScore },
    });
  } catch (error) {
    await prisma.interviewReport.updateMany({
      where, data: { status: "FAILED", runId: null, errorCode: publicFailure(error) },
    });
  }
}
