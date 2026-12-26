// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Contract between the instructor panel and the platform API for the AI course builder.
// The platform forwards to the course engine; these shapes are the part the browser sees.

export type BuilderScope = {
  /** "organization": the instructor builds for an org they mentor or admin. "personal": for themselves. */
  kind: "organization" | "personal";
  id: string;
  name: string;
};

export type BuilderStatus = {
  enabled: boolean;
  /** True when the engine answers with canned text (a demo engine), so the screens can say so. */
  demo: boolean;
  scope: BuilderScope | null;
  /** The platform needs ZIP import enabled for the instructor before a finished course can be imported. */
  canImport: boolean;
  maxBudgetUsd: number;
};

export type BuilderGrounding = "open" | "hybrid" | "strict";

export type BuilderSourceDoc = { id: string; title: string; kind: string; warnings: string[] };
export type BuilderSourceSet = { id: string; title: string; docs: BuilderSourceDoc[] };

export type BuilderIntakeMessage = { role: "instructor" | "assistant"; text: string; at: string };

/** "topic": the subject itself. "expert": what researchers and practitioners know about teaching it. */
export type BuilderResearchLane = "topic" | "expert";

export type BuilderFinding = { lane: BuilderResearchLane; text: string; basis: "web" | "established" };

export type BuilderResearch = {
  /** "none": no web research was started for this chat. */
  status: "none" | "running" | "done";
  rounds: number;
  maxRounds: number;
  queries: { query: string; lane?: BuilderResearchLane; status: "running" | "done" | "failed" }[];
  sources: { url: string; title: string; lane?: BuilderResearchLane }[];
  /** In plain words, why nothing could be read. Null when there is no problem. */
  issue?: string | null;
};

export type BuilderIntake = {
  id: string;
  topic: string;
  grounding: BuilderGrounding;
  status: "discussing" | "ready" | "launched" | "cancelled";
  ready: boolean;
  missing: string[];
  reply: string;
  suggestions: string[];
  messages: BuilderIntakeMessage[];
  draftBrief: Record<string, unknown>;
  /** How many of the required course details are settled. */
  progress: { done: number; total: number; items?: { label: string; done: boolean }[] };
  research: BuilderResearch;
  /** What the builder has learned so far, from the web and from established research. */
  findings?: BuilderFinding[];
  runId: string | null;
};

export type BuilderRunStatus = "running" | "waiting" | "paused" | "failed" | "done" | "cancelled";

/** One row of the list of builds. The full record (steps, open gates) comes from a single run. */
export type BuilderRunSummary = {
  id: string;
  title: string;
  status: BuilderRunStatus;
  spentUsd: number;
  createdAt: string;
};

export type BuilderRun = BuilderRunSummary & {
  budgetUsd: number;
  statusNote: string | null;
  updatedAt: string;
  steps: { done: number; running: number; waiting: number; failed: number; total: number };
  openGates: { id: string; kind: string; title: string; createdAt: string }[];
};

export type BuilderGate = {
  id: string;
  kind: "brief" | "roadmap" | "plans" | "publish" | string;
  title: string;
  status: "open" | "approved" | "changes" | string;
  subject: { read: string[]; flags: string[]; reports: string[]; summary?: string };
  feedback: string | null;
  created_at: string;
};

export type BuilderGateDecision = {
  decision: "approve" | "changes";
  feedback?: string;
};

export type BuilderEvent = { id: number; level: "info" | "warn" | "error" | string; message: string; at: string };

export type BuilderCostRow = {
  stage: string;
  model: string;
  calls: number;
  cost_usd: number;
};

export type BuilderKnowledgeBase = { id: string; name: string; description: string; docCount?: number };

export type BuilderImportResult = { courseSlug: string };
