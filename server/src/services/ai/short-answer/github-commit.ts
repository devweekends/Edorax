import { z } from "zod";

export type GitHubCommitRef = {
  owner: string;
  repo: string;
  sha: string;
  url: string;
};

export type GitHubCommitEvidence = {
  url: string;
  sha: string;
  message: string;
  filesSummary: string;
  patches: string;
  truncated: boolean;
};

const COMMIT_URL_RE = /https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})\/commit\/([0-9a-fA-F]{7,40})(?![A-Za-z0-9_-])/;

const SKIPPED_EXTENSIONS = new Set([
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".pdf",
  ".woff",
  ".woff2",
  ".lock",
]);

const SKIPPED_BASENAMES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock"]);

const commitApiSchema = z.object({
  sha: z.string().optional(),
  commit: z.object({
    message: z.string(),
  }),
  files: z
    .array(
      z.object({
        filename: z.string(),
        status: z.string().optional().default("modified"),
        additions: z.number().optional().default(0),
        deletions: z.number().optional().default(0),
        patch: z.string().optional(),
      })
    )
    .optional()
    .default([]),
});

/** Extracts the first GitHub commit link from a URL or freeform answer text. */
export function parseGitHubCommitUrl(value: string | undefined | null): GitHubCommitRef | null {
  if (!value) return null;
  const match = COMMIT_URL_RE.exec(value);
  if (!match) return null;
  const owner = match[1]!;
  const repo = match[2]!;
  const sha = match[3]!;
  return {
    owner,
    repo,
    sha,
    url: `https://github.com/${owner}/${repo}/commit/${sha}`,
  };
}

export function isSkippedFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  if (SKIPPED_BASENAMES.has(base)) return true;
  for (const ext of SKIPPED_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

export function filePriority(filename: string): number {
  const lower = filename.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  if (base === "readme.md" || base.startsWith("readme.") || base === "results.md") return 0;
  // Test files: name.test.ts, name.spec.js, test_name.py, name_test.go, and anything in a tests folder.
  if (/\.(test|spec)\.[a-z0-9]+$/i.test(lower) || /(^|\/)test_[^/]*\.py$/.test(lower) || /_test\.(py|go)$/.test(lower) || /(^|\/)(tests?|__tests__)\//.test(lower)) return 1;
  if (/\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|sql)$/i.test(lower)) return 2;
  if (lower.endsWith(".md")) return 3;
  return 4;
}

/**
 * Fetches read-only metadata and bounded diff excerpts for one public GitHub commit.
 * Never throws; returns null on missing, private, rate-limited, or invalid commits.
 */
export async function fetchGitHubCommitEvidence(
  ref: GitHubCommitRef,
  options: { token?: string; fetchImpl?: typeof fetch; timeoutMs?: number; maxChars?: number; perFileMaxChars?: number } = {}
): Promise<GitHubCommitEvidence | null> {
  const doFetch = options.fetchImpl ?? fetch;
  const maxChars = options.maxChars ?? 12_000;
  const perFileMaxChars = options.perFileMaxChars ?? 1_500;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "edorax-short-answer-grader",
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const url = `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/commits/${encodeURIComponent(ref.sha)}`;
  let response: Response;
  try {
    response = await doFetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      redirect: "follow",
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;

  const rawJson = await response.json().catch(() => null);
  const parsed = commitApiSchema.safeParse(rawJson);
  if (!parsed.success) return null;

  const { commit, files } = parsed.data;
  const { filesSummary, patches, truncated } = summariseFiles(files, { maxChars, perFileMaxChars });

  return {
    url: ref.url,
    sha: parsed.data.sha ?? ref.sha,
    message: commit.message.trim().slice(0, 1_500),
    filesSummary,
    patches,
    truncated,
  };
}

export type ChangedFile = { filename: string; status?: string; additions?: number; deletions?: number; patch?: string };

/** Turns a list of changed files into a bounded summary and diff excerpts, README and tests first. */
export function summariseFiles(
  files: ChangedFile[],
  caps: { maxChars: number; perFileMaxChars: number },
): { filesSummary: string; patches: string; truncated: boolean } {
  const { maxChars, perFileMaxChars } = caps;
  const summaryLines = files
    .slice(0, 40)
    .map((file) => `- ${file.filename} (${file.status ?? "modified"}, +${file.additions ?? 0}/-${file.deletions ?? 0})`);
  if (files.length > 40) {
    summaryLines.push(`- ... and ${files.length - 40} more files`);
  }

  const orderedFiles = files
    .map((file, index) => ({ file, index }))
    .filter(({ file }) => !isSkippedFile(file.filename) && typeof file.patch === "string" && file.patch.trim().length > 0)
    .sort((a, b) => filePriority(a.file.filename) - filePriority(b.file.filename) || a.index - b.index);

  let usedChars = 0;
  let truncated = files.length > 40;
  const patchBlocks: string[] = [];

  for (const { file } of orderedFiles) {
    const header = `--- ${file.filename} ---\n`;
    const rawPatch = file.patch!.trim();
    const clippedByFileCap = rawPatch.length > perFileMaxChars;
    const body = clippedByFileCap
      ? `${rawPatch.slice(0, perFileMaxChars)}\n[file excerpt truncated]`
      : rawPatch;
    if (clippedByFileCap) truncated = true;
    const block = `${header}${body}`;
    if (usedChars + block.length <= maxChars) {
      patchBlocks.push(block);
      usedChars += block.length + 2;
      continue;
    }

    const remaining = maxChars - usedChars - header.length;
    if (remaining >= 160) {
      patchBlocks.push(`${header}${rawPatch.slice(0, remaining)}\n[truncated]`);
    }
    truncated = true;
    break;
  }

  return { filesSummary: summaryLines.join("\n"), patches: patchBlocks.join("\n\n"), truncated };
}
