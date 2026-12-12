import type { Readable } from "node:stream";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import type {
  BuilderCostRow, BuilderEvent, BuilderRunSummary, BuilderGate, BuilderImportResult, BuilderIntake, BuilderKnowledgeBase, BuilderRun,
  BuilderScope, BuilderSourceSet, BuilderStatus,
} from "../../shared/ai-builder/api.js";
import type { SessionUser } from "../../types/auth.js";
import { AppError, ConflictError } from "../../utils/errors.js";
import { importCourseZip } from "../teach/course-import.js";
import { aiBuilderConfigured, engineIsDemo, engineRequest } from "./engine-client.js";
import { resolveBuilderScope } from "./scope.js";

/**
 * The instructor panel's AI course builder. Each function is one allowed call to the engine,
 * with the scope (whose area) decided by the platform. There is no generic proxy: the browser
 * can only do what is listed here.
 */

const MAX_UPLOAD_BYTES = 50_000_000;

export async function builderStatus(user: SessionUser): Promise<BuilderStatus> {
  const account = await prisma.user.findUnique({ where: { id: user.id }, select: { zipImportEnabled: true } });
  const base = { canImport: Boolean(account?.zipImportEnabled), maxBudgetUsd: env.AI_BUILDER_MAX_BUDGET_USD };
  if (!aiBuilderConfigured()) return { enabled: false, demo: false, scope: null, ...base };
  const scope = await resolveBuilderScope(user);
  return { enabled: true, demo: await engineIsDemo(scope), scope, ...base };
}

// ─── Sources and knowledge bases ────────────────────────────────────────────

export async function uploadSourceFiles(scope: BuilderScope, body: Readable, contentType: string, contentLength: number | undefined): Promise<BuilderSourceSet> {
  if (contentLength !== undefined && contentLength > MAX_UPLOAD_BYTES) {
    throw new AppError("The files are too large. Send at most 50 MB at once.", 413, "AI_BUILDER_TOO_LARGE");
  }
  return engineRequest(scope, "POST", "/sources", { stream: { body, contentType, contentLength }, timeoutMs: 120_000 });
}

export const addSources = (scope: BuilderScope, input: { title?: string; urls: string[]; inline: { title: string; text: string }[] }, user: SessionUser): Promise<BuilderSourceSet> =>
  engineRequest(scope, "POST", "/sources", { json: { ...input, createdBy: user.id }, timeoutMs: 60_000 });

export const listSourceSets = (scope: BuilderScope) => engineRequest<BuilderSourceSet[]>(scope, "GET", "/sources");
export const listKnowledgeBases = (scope: BuilderScope) => engineRequest<BuilderKnowledgeBase[]>(scope, "GET", "/knowledge");

// ─── Intake chat ────────────────────────────────────────────────────────────

export const startIntake = (
  scope: BuilderScope, user: SessionUser,
  input: { topic: string; grounding: "open" | "hybrid" | "strict"; sourceSetId?: string; knowledgeBaseIds: string[] },
): Promise<BuilderIntake> => withInstructorContext(scope, user, (context) =>
  engineRequest(scope, "POST", "/intake", { json: { ...input, createdBy: user.id, context }, timeoutMs: 120_000 }));

/**
 * What the platform knows about the instructor, sent with the first message so the chat does not
 * ask for it and can say when a new topic overlaps a course they already have.
 */
async function withInstructorContext<T>(
  scope: BuilderScope, user: SessionUser,
  run: (context: { instructorName?: string; organization?: string; existingCourses: string[] }) => Promise<T>,
): Promise<T> {
  const courses = await prisma.course.findMany({
    where: { mentorId: user.id }, select: { title: true }, orderBy: { createdAt: "desc" }, take: 50,
  });
  return run({
    instructorName: user.name ?? undefined,
    organization: scope.kind === "organization" ? scope.name : undefined,
    existingCourses: courses.map((course) => course.title).filter(Boolean),
  });
}

export const getIntake = (scope: BuilderScope, id: string) => engineRequest<BuilderIntake>(scope, "GET", `/intake/${id}`);

export const sendIntakeMessage = (scope: BuilderScope, id: string, text: string): Promise<BuilderIntake> =>
  engineRequest(scope, "POST", `/intake/${id}/messages`, { json: { text }, timeoutMs: 120_000 });

export const launchIntake = (
  scope: BuilderScope, user: SessionUser, id: string,
  input: { budgetUsd: number; approvePlans: boolean; maxRounds: number },
): Promise<{ runId: string; sessionId: string }> =>
  engineRequest(scope, "POST", `/intake/${id}/launch`, {
    json: { budgetUsd: input.budgetUsd, options: { approvePlans: input.approvePlans, maxRounds: input.maxRounds }, createdBy: user.id },
  });

export const cancelIntake = (scope: BuilderScope, id: string) => engineRequest<{ ok: true }>(scope, "POST", `/intake/${id}/cancel`, { json: {} });

// ─── Runs ───────────────────────────────────────────────────────────────────

export const listRuns = (scope: BuilderScope) => engineRequest<BuilderRunSummary[]>(scope, "GET", "/runs");
export const getRun = (scope: BuilderScope, id: string) => engineRequest<BuilderRun>(scope, "GET", `/runs/${id}`);
export const listGates = (scope: BuilderScope, id: string) => engineRequest<BuilderGate[]>(scope, "GET", `/runs/${id}/gates`);
export const listEvents = (scope: BuilderScope, id: string, after: number) => engineRequest<BuilderEvent[]>(scope, "GET", `/runs/${id}/events?after=${after}`);
export const listCosts = (scope: BuilderScope, id: string) => engineRequest<BuilderCostRow[]>(scope, "GET", `/runs/${id}/costs`);
export const readArtifact = (scope: BuilderScope, id: string, path: string) =>
  engineRequest<{ text: string }>(scope, "GET", `/runs/${id}/artifact?path=${encodeURIComponent(path)}`);
export const cancelRun = (scope: BuilderScope, id: string) => engineRequest<{ ok: true }>(scope, "POST", `/runs/${id}/cancel`, { json: {} });

export const decideGate = (
  scope: BuilderScope, user: SessionUser, id: string, gateId: string,
  input: { decision: "approve" | "changes"; feedback?: string; modules?: Record<string, string>; chapters?: Record<string, string> },
) => engineRequest<{ ok: true }>(scope, "POST", `/runs/${id}/gates/${gateId}`, { json: { ...input, decidedBy: user.id } });

/**
 * Bring a finished course into the instructor's own courses. The engine's package is the same
 * ZIP the dashboard import takes, so it goes through the same checks and the same importer.
 */
export async function importFinishedRun(scope: BuilderScope, user: SessionUser, id: string): Promise<BuilderImportResult> {
  const run = await getRun(scope, id);
  if (run.status !== "done") throw new ConflictError("The course is not finished yet.", "AI_BUILDER_RUN_NOT_DONE");
  const zip = await engineRequest<Buffer>(scope, "GET", `/runs/${id}/package.zip`, { raw: true, timeoutMs: 60_000 });
  return (await importCourseZip(user, zip)) as BuilderImportResult;
}
