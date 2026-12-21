import { z } from "zod";
import { filePriority, isSkippedFile, summariseFiles, type ChangedFile, type GitHubCommitEvidence } from "./github-commit.js";

// A learner who keeps one repository for a whole course pastes a repository link, or a link to the
// branch for the chapter. The grader reads the branch's work compared with the default branch, so a
// small last commit does not hide what the chapter built. A plain repository link reads the files
// themselves. Public repositories only, and bounded like the single commit reader.

export type GitHubRepoRef = {
  owner: string;
  repo: string;
  /** Null for a plain repository link, which means the default branch. */
  branch: string | null;
  url: string;
};

const NAME = "[A-Za-z0-9-]{1,39}";
const REPO = "[A-Za-z0-9._-]{1,100}";
// Not followed by more of a repo name, so a longer path such as /commit/... or /pull/... is not read as a repo link.
const REPO_LINK_RE = new RegExp(`https://github\\.com/(${NAME})/(${REPO})(?:/tree/([^\\s?#)"'<>]+))?(?=[\\s/?#)"'<>,.;]|$)`);
const TREE_ONLY_RE = /^[^\s]+$/;

/**
 * Finds the first repository or branch link in a URL or free text. Links to a commit, a pull
 * request, a file or anything else inside a repository are not repository links.
 */
export function parseGitHubRepoLink(value: string | undefined | null): GitHubRepoRef | null {
  if (!value) return null;
  for (const match of value.matchAll(new RegExp(REPO_LINK_RE.source, "g"))) {
    const owner = match[1]!;
    const repoRaw = match[2]!;
    const repo = repoRaw.replace(/\.git$/, "").replace(/\.+$/, "");
    const after = value.slice((match.index ?? 0) + match[0].length);
    const branchRaw = match[3];
    // A path such as /commit/<sha> or /blob/main/file after a bare repo link is not a repo link.
    if (!branchRaw && /^\/(?!$)/.test(after) && !/^\/(?:[?#]|$|\s)/.test(after)) continue;
    if (!repo || repo === "." || repo === "..") continue;
    let branch: string | null = null;
    if (branchRaw) {
      let decoded = branchRaw;
      try {
        decoded = decodeURIComponent(branchRaw);
      } catch {
        // keep the raw text
      }
      decoded = decoded.replace(/\/+$/, "").replace(/[.,;]+$/, "");
      if (!decoded || !TREE_ONLY_RE.test(decoded) || decoded.includes("..")) continue;
      branch = decoded;
    }
    return { owner, repo, branch, url: `https://github.com/${owner}/${repo}${branch ? `/tree/${branch}` : ""}` };
  }
  return null;
}

type Options = { token?: string; fetchImpl?: typeof fetch; timeoutMs?: number; maxChars?: number; perFileMaxChars?: number };

const repoApiSchema = z.object({ default_branch: z.string().min(1), private: z.boolean().optional() });

const compareApiSchema = z.object({
  ahead_by: z.number().optional().default(0),
  behind_by: z.number().optional().default(0),
  commits: z
    .array(z.object({ sha: z.string(), commit: z.object({ message: z.string() }) }))
    .optional()
    .default([]),
  files: z
    .array(
      z.object({
        filename: z.string(),
        status: z.string().optional().default("modified"),
        additions: z.number().optional().default(0),
        deletions: z.number().optional().default(0),
        patch: z.string().optional(),
      }),
    )
    .optional()
    .default([]),
});

const treeApiSchema = z.object({
  sha: z.string().optional(),
  truncated: z.boolean().optional(),
  tree: z
    .array(z.object({ path: z.string(), type: z.string(), size: z.number().optional() }))
    .optional()
    .default([]),
});

const contentsApiSchema = z.object({ content: z.string().optional(), encoding: z.string().optional() });

const MAX_FILES_READ = 6;
const MAX_FILE_BYTES = 200_000;
const MAX_TREE_LINES = 200;
const SKIPPED_FOLDERS = /(^|\/)(node_modules|\.venv|venv|__pycache__|dist|build|\.git|\.next|coverage)(\/|$)/;

/**
 * Reads the evidence for a repository link. A branch other than the default is compared with the
 * default branch. The default branch, or a plain repository link, is read as a file list plus the
 * first few files, README and tests first. Never throws; returns null for a missing or private
 * repository, a missing branch, a rate limit or an unexpected answer.
 */
export async function fetchGitHubRepoEvidence(ref: GitHubRepoRef, options: Options = {}): Promise<GitHubCommitEvidence | null> {
  const doFetch = options.fetchImpl ?? fetch;
  const maxChars = options.maxChars ?? 12_000;
  const perFileMaxChars = options.perFileMaxChars ?? 1_500;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "edorax-short-answer-grader",
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const get = async <T>(path: string, schema: z.ZodType<T>): Promise<T | null> => {
    try {
      const response = await doFetch(`https://api.github.com${path}`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
        redirect: "follow",
      });
      if (!response.ok) return null;
      const parsed = schema.safeParse(await response.json().catch(() => null));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  };

  const base = `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const repo = await get(base, repoApiSchema);
  if (!repo || repo.private) return null;
  const defaultBranch = repo.default_branch;

  // A branch name can hold slashes, and a link may carry a folder after it. Try the whole text,
  // then shorter beginnings, at most three tries.
  const candidates: string[] = [];
  if (ref.branch) {
    const parts = ref.branch.split("/");
    for (let n = parts.length; n >= Math.max(1, parts.length - 2); n--) candidates.push(parts.slice(0, n).join("/"));
  }

  if (ref.branch && candidates.length) {
    for (const branch of candidates) {
      if (branch === defaultBranch) return readFiles(branch);
      const compare = await get(
        `${base}/compare/${encodeURIComponent(defaultBranch)}...${branch.split("/").map(encodeURIComponent).join("/")}`,
        compareApiSchema,
      );
      if (!compare) continue;
      const { filesSummary, patches, truncated } = summariseFiles(compare.files, { maxChars, perFileMaxChars });
      const messages = compare.commits
        .slice(-10)
        .map((entry) => `- ${entry.commit.message.split("\n")[0]!.slice(0, 160)}`)
        .join("\n");
      const head = compare.commits[compare.commits.length - 1]?.sha ?? "";
      const lines = [
        `Branch ${branch} compared with ${defaultBranch}: ${compare.ahead_by} commit(s) ahead, ${compare.behind_by} behind.`,
        compare.ahead_by === 0 ? "The branch has no work beyond the default branch." : `Latest commit messages:\n${messages}`,
      ];
      return {
        url: `https://github.com/${ref.owner}/${ref.repo}/tree/${branch}`,
        sha: head,
        message: lines.join("\n").slice(0, 1_500),
        filesSummary,
        patches,
        truncated: truncated || compare.files.length >= 300,
      };
    }
    return null;
  }
  return readFiles(defaultBranch);

  async function readFiles(branch: string): Promise<GitHubCommitEvidence | null> {
    const tree = await get(`${base}/git/trees/${branch.split("/").map(encodeURIComponent).join("/")}?recursive=1`, treeApiSchema);
    if (!tree) return null;
    const blobs = tree.tree.filter((entry) => entry.type === "blob" && !SKIPPED_FOLDERS.test(entry.path));
    const listed = blobs.slice(0, MAX_TREE_LINES).map((entry) => `- ${entry.path}`);
    if (blobs.length > MAX_TREE_LINES) listed.push(`- ... and ${blobs.length - MAX_TREE_LINES} more files`);

    const readable = blobs
      .filter((entry) => !isSkippedFile(entry.path) && (entry.size ?? 0) <= MAX_FILE_BYTES)
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => filePriority(a.entry.path) - filePriority(b.entry.path) || a.index - b.index)
      .slice(0, MAX_FILES_READ);

    const files: ChangedFile[] = [];
    for (const { entry } of readable) {
      const contents = await get(
        `${base}/contents/${entry.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`,
        contentsApiSchema,
      );
      if (!contents?.content || contents.encoding !== "base64") continue;
      const text = Buffer.from(contents.content, "base64").toString("utf8");
      // A file with control bytes is a binary, not text worth reading.
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u0008\u000e-\u001f]/.test(text.slice(0, 2_000))) continue;
      files.push({ filename: entry.path, patch: text });
    }
    const { patches, truncated } = summariseFiles(files, { maxChars, perFileMaxChars });
    return {
      url: `https://github.com/${ref.owner}/${ref.repo}${branch === defaultBranch && !ref.branch ? "" : `/tree/${branch}`}`,
      sha: tree.sha ?? "",
      message: `Repository ${ref.owner}/${ref.repo}, branch ${branch}: ${blobs.length} files. The first files are shown below, README and tests first.`,
      filesSummary: listed.join("\n"),
      patches,
      truncated: truncated || Boolean(tree.truncated) || readable.length < blobs.length,
    };
  }
}
