import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../db/prisma.js";
import { rateLimitsEnabled } from "../config/env.js";
import { slidingWindowAllows } from "../middlewares/rate-limit.js";
import { BadRequestError, NotFoundError, TooManyRequestsError, UnauthorizedError } from "../utils/errors.js";

// A shell lab the learner runs in THEIR OWN GitHub Codespace, on their own repository and their own
// free hours. Edorax never creates or embeds a Codespace and never holds a GitHub token. It does
// three small things:
//   1. a connect step: the learner signs in on Edorax and copies a one-time code into their
//      Codespace, which swaps it for a token that can only tick steps of this one lab;
//   2. it takes step reports from that token (adding steps only, like the lab page's own saves);
//   3. it reads the result of the learner's public GitHub Actions run, and only believes it when
//      the grading files in their repository are exactly the template's.

/** The labs that can run in a Codespace, and the template repository each one starts from. */
export const CODESPACE_LABS: Record<string, { template: string }> = {
  "linux-package-management": { template: "ZeeshanAdilButt/edorax-lab-linux-package-management" },
};

/** The Actions workflow and job the template grades with. */
export const GRADE_WORKFLOW_PATH = ".github/workflows/grade.yml";
/** Files whose content decides the grade. A learner repository must carry them exactly as the template has them. */
export const GRADER_FILES = [".github/workflows/grade.yml", "lab/grade.py", "lab/verify_shell_lab.py", "lab/lab.yaml"] as const;

const CODE_PREFIX = "lab-code:";
const TOKEN_PREFIX = "lab-token:";
const CODE_TTL_MS = 120_000;
const TOKEN_TTL_MS = 12 * 60 * 60_000;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const challengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export function isCodespaceLab(slug: string): boolean {
  return Object.prototype.hasOwnProperty.call(CODESPACE_LABS, slug);
}

type LabData = { slug?: string; steps?: Record<string, unknown>[] } & Record<string, unknown>;

async function loadLab(slug: string): Promise<LabData> {
  if (!isCodespaceLab(slug)) throw new NotFoundError("This lab does not run in a Codespace");
  const row = await prisma.shellLab.findFirst({ where: { slug, active: true }, select: { data: true } });
  if (!row) throw new NotFoundError("This lab does not run in a Codespace");
  return row.data as LabData;
}

/** The lab for the page: what to read and do, but no check scripts, mistake scripts or solutions. */
export function publicCodespaceLab(lab: LabData): Record<string, unknown> {
  const { setup: _setup, boot: _boot, shutdown: _shutdown, machines: _machines, ...rest } = lab;
  const steps = Array.isArray(lab.steps) ? lab.steps : [];
  return {
    ...rest,
    steps: steps.map(({ solution: _solution, mistakes: _mistakes, checks, ...step }) => ({
      ...step,
      checks: Array.isArray(checks)
        ? (checks as Record<string, unknown>[]).map((check) => ({ id: check.id, label: check.label, run: "", fail: check.fail }))
        : undefined,
    })),
  };
}

export async function codespaceLab(slug: string) {
  const lab = await loadLab(slug);
  const template = CODESPACE_LABS[slug]!.template;
  return { lab: publicCodespaceLab(lab), template: { repo: template, url: `https://github.com/${template}` } };
}

// ---- Connect: a one-time code, swapped for a token that can only report this lab's steps ----

/** Signed-in learner: a short-lived, single-use code bound to a verifier that only their Codespace holds. */
export async function authorizeCodespace(userId: string, challenge: string, slug: string): Promise<{ code: string; expiresInSeconds: number }> {
  await loadLab(slug);
  const code = randomBytes(32).toString("base64url");
  await prisma.verificationToken.deleteMany({ where: { identifier: { startsWith: CODE_PREFIX }, expires: { lt: new Date() } } });
  await prisma.verificationToken.create({
    data: { identifier: `${CODE_PREFIX}${challenge}:${userId}:${slug}`, token: hash(code), expires: new Date(Date.now() + CODE_TTL_MS) },
  });
  return { code, expiresInSeconds: CODE_TTL_MS / 1000 };
}

/** The Codespace swaps its code and verifier for a report token. One use, tied to one learner and one lab. */
export async function exchangeCodespace(code: string, verifier: string): Promise<{ token: string; expiresAt: string; lab: string }> {
  const expected = `${CODE_PREFIX}${challengeOf(verifier)}:`;
  return prisma.$transaction(async (tx) => {
    const row = await tx.verificationToken.findUnique({ where: { token: hash(code) } });
    if (!row || row.expires <= new Date() || !row.identifier.startsWith(expected)) {
      throw new BadRequestError("This code has expired or is not valid. Run lab connect in your Codespace for a new link.", "CODESPACE_CODE_INVALID");
    }
    const [userId, slug] = row.identifier.slice(expected.length).split(":");
    if (!userId || !slug) throw new BadRequestError("This code is not valid.", "CODESPACE_CODE_INVALID");
    const used = await tx.verificationToken.deleteMany({ where: { token: row.token, identifier: row.identifier, expires: { gt: new Date() } } });
    if (used.count !== 1) throw new BadRequestError("This code has already been used. Run lab connect again.", "CODESPACE_CODE_INVALID");
    const identifier = `${TOKEN_PREFIX}${userId}:${slug}`;
    await tx.verificationToken.deleteMany({ where: { identifier } }); // one Codespace connection per learner and lab
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now() + TOKEN_TTL_MS);
    await tx.verificationToken.create({ data: { identifier, token: hash(token), expires } });
    return { token, expiresAt: expires.toISOString(), lab: slug };
  });
}

/** Who a report token belongs to. It opens nothing else on the API. */
async function reporter(token: string): Promise<{ userId: string; slug: string }> {
  const row = token ? await prisma.verificationToken.findUnique({ where: { token: hash(token) } }) : null;
  if (!row || !row.identifier.startsWith(TOKEN_PREFIX) || row.expires <= new Date()) {
    throw new UnauthorizedError("This Codespace is not connected, or its connection ran out. Run lab connect again.");
  }
  const [userId, slug] = row.identifier.slice(TOKEN_PREFIX.length).split(":");
  if (!userId || !slug) throw new UnauthorizedError("This Codespace is not connected.");
  return { userId, slug };
}

/** Step ids a Codespace may report: the lab's machine steps. Quiz steps are answered on the page. */
export function reportableSteps(lab: LabData): Set<string> {
  const steps = Array.isArray(lab.steps) ? lab.steps : [];
  return new Set(steps.filter((step) => !step.quiz && typeof step.id === "string").map((step) => step.id as string));
}

/** Adds passed steps to the learner's saved progress for this lab. It never removes a step. */
export async function reportCodespaceSteps(token: string, steps: unknown): Promise<{ lab: string; steps: string[] }> {
  const { userId, slug } = await reporter(token);
  // Counted per learner and lab, once the token is known: a bounded key an attacker cannot multiply,
  // and one that learners sharing GitHub's outbound addresses do not spend between them.
  if (rateLimitsEnabled && !slidingWindowAllows(`codespace-report:${userId}:${slug}`, 120, 10 * 60_000)) {
    throw new TooManyRequestsError("This Codespace is reporting too often. It will catch up in a few minutes.");
  }
  if (!Array.isArray(steps) || steps.length > 100 || steps.some((step) => typeof step !== "string")) {
    throw new BadRequestError("steps must be a short list of step ids");
  }
  const allowed = reportableSteps(await loadLab(slug));
  const reported = [...new Set(steps as string[])].filter((id) => allowed.has(id));
  // Read, merge and write under one lock per learner and lab, so two reports at once cannot each read the
  // old list and the later write drop the earlier one's step.
  const merged = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${slug}))`;
    const current = (await tx.shellLabProgress.findUnique({ where: { userId_labSlug: { userId, labSlug: slug } }, select: { steps: true } }))?.steps ?? [];
    const next = [...new Set([...current, ...reported])];
    if (next.length !== current.length) {
      await tx.shellLabProgress.upsert({
        where: { userId_labSlug: { userId, labSlug: slug } },
        create: { userId, labSlug: slug, steps: next },
        update: { steps: next },
      });
    }
    return next;
  });
  return { lab: slug, steps: merged };
}

// ---- The final grade: the learner's own GitHub Actions run, read from their public repository ----

export type CodespaceGrade =
  | { state: "none"; message: string }
  | { state: "pending"; runUrl: string }
  | { state: "passed"; runUrl: string; commit: string }
  | { state: "failed"; runUrl: string; commit: string }
  | { state: "changed"; files: string[] };

const GITHUB_API = "https://api.github.com";
const GITHUB_RAW = "https://raw.githubusercontent.com";
const REPO = /^([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/;

export function parseRepo(value: string): { owner: string; repo: string } | null {
  const match = REPO.exec(value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, ""));
  return match ? { owner: match[1]!, repo: match[2]! } : null;
}

type FetchLike = typeof fetch;
type RunRow = { path?: string; status: string; conclusion: string | null; html_url: string; head_sha: string; run_started_at?: string };

/** Pure: which of the grading files differ from the template's. */
export function changedGraderFiles(learner: Record<string, string | null>, template: Record<string, string | null>): string[] {
  return GRADER_FILES.filter((path) => template[path] == null || learner[path] !== template[path]);
}

/** Pure: the latest run of the grading workflow on one commit decides. */
export function summariseGrade(runs: RunRow[], commit: string): CodespaceGrade {
  const mine = runs.filter((run) => run.head_sha === commit && run.path === GRADE_WORKFLOW_PATH);
  const latest = [...mine].sort((a, b) => (b.run_started_at ?? "").localeCompare(a.run_started_at ?? ""))[0];
  if (!latest) return { state: "none", message: "GitHub Actions has not started grading this submission yet." };
  if (latest.status !== "completed") return { state: "pending", runUrl: latest.html_url };
  return { state: latest.conclusion === "success" ? "passed" : "failed", runUrl: latest.html_url, commit };
}

const templateCache = new Map<string, { at: number; files: Record<string, string | null> }>();

export async function codespaceGrade(slug: string, repoInput: string, options: { token?: string; fetchImpl?: FetchLike } = {}): Promise<CodespaceGrade> {
  if (!isCodespaceLab(slug)) throw new NotFoundError("This lab does not run in a Codespace");
  const ref = parseRepo(repoInput);
  if (!ref) throw new BadRequestError("Write your repository as owner/name, for example your-name/lab-package-management.");
  const doFetch = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "edorax-codespace-lab" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const api = async <T>(path: string): Promise<T | null> => {
    const response = await doFetch(`${GITHUB_API}${path}`, { headers, signal: AbortSignal.timeout(10_000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new BadRequestError("GitHub could not be reached just now. Try again in a minute.");
    return (await response.json()) as T;
  };
  const raw = async (repo: string, sha: string, path: string): Promise<string | null> => {
    const response = await doFetch(`${GITHUB_RAW}/${repo}/${sha}/${path}`, { headers: { "User-Agent": headers["User-Agent"]! }, signal: AbortSignal.timeout(10_000) });
    return response.ok ? await response.text() : null;
  };
  const files = async (repo: string, sha: string) => Object.fromEntries(await Promise.all(GRADER_FILES.map(async (path) => [path, await raw(repo, sha, path)] as const)));

  const full = `${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const info = await api<{ private: boolean; fork: boolean }>(`/repos/${full}`);
  if (!info) return { state: "none", message: "That repository was not found. Check the name, and make it Public so Edorax can read the result." };
  if (info.private) return { state: "none", message: "That repository is Private. Make it Public (Settings, then Danger zone) so Edorax can read the grade. It holds no answers." };
  const branch = await api<{ commit: { sha: string } }>(`/repos/${full}/branches/submission`);
  if (!branch) return { state: "none", message: "No submission yet. Run lab submit in your Codespace." };
  const commit = branch.commit.sha;

  const templateRepo = CODESPACE_LABS[slug]!.template;
  let template = templateCache.get(templateRepo);
  if (!template || Date.now() - template.at > 5 * 60_000) {
    template = { at: Date.now(), files: await files(templateRepo, "HEAD") };
    templateCache.set(templateRepo, template);
  }
  const changed = changedGraderFiles(await files(`${ref.owner}/${ref.repo}`, commit), template.files);
  if (changed.length) return { state: "changed", files: changed };

  const runs = await api<{ workflow_runs: RunRow[] }>(`/repos/${full}/actions/runs?branch=submission&head_sha=${commit}&per_page=20`);
  return summariseGrade(runs?.workflow_runs ?? [], commit);
}
