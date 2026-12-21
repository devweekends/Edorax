import { describe, expect, it, vi } from "vitest";
import { buildShortAnswerGradePrompt, gradeShortAnswerWithLlm } from "../../../../src/services/ai/short-answer/grade.js";
import { fetchGitHubRepoEvidence, parseGitHubRepoLink } from "../../../../src/services/ai/short-answer/github-repo.js";
import { OpenQuestionConfigSchema } from "../../../../src/shared/blocks/open-question/schema.js";

const config = OpenQuestionConfigSchema.parse({
  prompt: "Paste the link to your repository with this chapter's work committed.",
  sampleAnswer: "A repository link with the chapter's files and passing tests.",
  autoGrade: "llm",
  maxAttempts: 3,
});

describe("parseGitHubRepoLink", () => {
  it("reads a plain repository link, with or without a slash, .git, or a full stop after it", () => {
    for (const value of [
      "https://github.com/ada/ai-repo",
      "https://github.com/ada/ai-repo/",
      "https://github.com/ada/ai-repo.git",
      "here it is: https://github.com/ada/ai-repo.",
      "My repo is https://github.com/ada/ai-repo, please check",
    ]) {
      expect(parseGitHubRepoLink(value)).toEqual({ owner: "ada", repo: "ai-repo", branch: null, url: "https://github.com/ada/ai-repo" });
    }
  });

  it("reads a branch link, including a branch name with a slash", () => {
    expect(parseGitHubRepoLink("https://github.com/ada/ai-repo/tree/ch-3-5")).toMatchObject({ branch: "ch-3-5", url: "https://github.com/ada/ai-repo/tree/ch-3-5" });
    expect(parseGitHubRepoLink("https://github.com/ada/ai-repo/tree/chapter/3-5?tab=readme")).toMatchObject({ branch: "chapter/3-5" });
    expect(parseGitHubRepoLink("see https://github.com/ada/ai-repo/tree/ch-3-5.")).toMatchObject({ branch: "ch-3-5" });
  });

  it("does not read links to a commit, a pull request, a file or another site as a repository", () => {
    expect(parseGitHubRepoLink("https://github.com/ada/ai-repo/commit/f4a714ec3568a3f8d5426c946369bb2596677c7e")).toBeNull();
    expect(parseGitHubRepoLink("https://github.com/ada/ai-repo/pull/12")).toBeNull();
    expect(parseGitHubRepoLink("https://github.com/ada/ai-repo/blob/main/README.md")).toBeNull();
    expect(parseGitHubRepoLink("https://gitlab.com/ada/ai-repo")).toBeNull();
    expect(parseGitHubRepoLink("https://github.com/ada")).toBeNull();
    expect(parseGitHubRepoLink("https://github.com/ada/ai-repo/tree/../secret")).toBeNull();
    expect(parseGitHubRepoLink("")).toBeNull();
    expect(parseGitHubRepoLink(undefined)).toBeNull();
  });
});

type Route = (url: string) => unknown | null;

/** A fake fetch: each request goes to `route`, which returns the JSON body or null for a 404. */
function fakeFetch(route: Route) {
  const seen: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    seen.push(url.replace("https://api.github.com", ""));
    const body = route(url.replace("https://api.github.com", ""));
    return body === null ? new Response("{}", { status: 404 }) : new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { impl, seen };
}

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

describe("fetchGitHubRepoEvidence, a branch link", () => {
  const route: Route = (path) => {
    if (path === "/repos/ada/ai-repo") return { default_branch: "main", private: false };
    if (path === "/repos/ada/ai-repo/compare/main...ch-3-5") {
      return {
        ahead_by: 3,
        behind_by: 0,
        commits: [
          { sha: "a1", commit: { message: "Add chunking\n\nbody" } },
          { sha: "b2", commit: { message: "Add vector store" } },
          { sha: "c3", commit: { message: "fix typo" } },
        ],
        files: [
          { filename: "app/store.py", status: "added", additions: 40, deletions: 0, patch: "+class InMemoryVectorStore: pass" },
          { filename: "README.md", status: "modified", additions: 4, deletions: 0, patch: "+Chapter 3.5 notes" },
          { filename: "tests/test_rag.py", status: "added", additions: 30, deletions: 0, patch: "+def test_rank(): pass" },
          { filename: "package-lock.json", status: "modified", additions: 900, deletions: 1, patch: "+lots of lock lines" },
        ],
      };
    }
    return null;
  };

  it("compares the branch with the default branch, so a tiny last commit does not hide the chapter", async () => {
    const { impl, seen } = fakeFetch(route);
    const evidence = await fetchGitHubRepoEvidence({ owner: "ada", repo: "ai-repo", branch: "ch-3-5", url: "x" }, { fetchImpl: impl });
    expect(evidence).not.toBeNull();
    expect(seen).toEqual(["/repos/ada/ai-repo", "/repos/ada/ai-repo/compare/main...ch-3-5"]);
    expect(evidence!.message).toContain("3 commit(s) ahead");
    expect(evidence!.message).toContain("- Add chunking");
    expect(evidence!.message).toContain("- fix typo");
    expect(evidence!.sha).toBe("c3");
    expect(evidence!.filesSummary).toContain("app/store.py");
    // README and tests come before source, and the lock file is left out of the excerpts.
    const order = ["README.md", "tests/test_rag.py", "app/store.py"].map((name) => evidence!.patches.indexOf(`--- ${name} ---`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(evidence!.patches).not.toContain("package-lock.json");
  });

  it("says so when the branch has no work beyond the default branch", async () => {
    const { impl } = fakeFetch((path) =>
      path === "/repos/ada/ai-repo" ? { default_branch: "main" } : path.includes("/compare/") ? { ahead_by: 0, behind_by: 2, commits: [], files: [] } : null,
    );
    const evidence = await fetchGitHubRepoEvidence({ owner: "ada", repo: "ai-repo", branch: "empty", url: "x" }, { fetchImpl: impl });
    expect(evidence!.message).toContain("no work beyond the default branch");
  });

  it("tries a shorter branch name when the link carries a folder after the branch", async () => {
    const { impl, seen } = fakeFetch((path) =>
      path === "/repos/ada/ai-repo"
        ? { default_branch: "main" }
        : path === "/repos/ada/ai-repo/compare/main...chapter/3-5"
          ? { ahead_by: 1, behind_by: 0, commits: [{ sha: "z", commit: { message: "work" } }], files: [] }
          : null,
    );
    const evidence = await fetchGitHubRepoEvidence({ owner: "ada", repo: "ai-repo", branch: "chapter/3-5/app", url: "x" }, { fetchImpl: impl });
    expect(evidence!.url).toBe("https://github.com/ada/ai-repo/tree/chapter/3-5");
    expect(seen.filter((path) => path.includes("/compare/"))).toEqual([
      "/repos/ada/ai-repo/compare/main...chapter/3-5/app",
      "/repos/ada/ai-repo/compare/main...chapter/3-5",
    ]);
  });

  it("returns null for a private repository, a missing repository and a missing branch", async () => {
    const priv = fakeFetch(() => ({ default_branch: "main", private: true }));
    expect(await fetchGitHubRepoEvidence({ owner: "a", repo: "b", branch: "x", url: "x" }, { fetchImpl: priv.impl })).toBeNull();
    const missing = fakeFetch(() => null);
    expect(await fetchGitHubRepoEvidence({ owner: "a", repo: "b", branch: null, url: "x" }, { fetchImpl: missing.impl })).toBeNull();
    const noBranch = fakeFetch((path) => (path === "/repos/a/b" ? { default_branch: "main" } : null));
    expect(await fetchGitHubRepoEvidence({ owner: "a", repo: "b", branch: "nope", url: "x" }, { fetchImpl: noBranch.impl })).toBeNull();
  });

  it("returns null when the network fails", async () => {
    const failing = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    expect(await fetchGitHubRepoEvidence({ owner: "a", repo: "b", branch: "x", url: "x" }, { fetchImpl: failing })).toBeNull();
  });
});

describe("fetchGitHubRepoEvidence, a plain repository link", () => {
  const route: Route = (path) => {
    if (path === "/repos/ada/ai-repo") return { default_branch: "main" };
    if (path.startsWith("/repos/ada/ai-repo/git/trees/main")) {
      return {
        sha: "treesha",
        tree: [
          { path: "README.md", type: "blob", size: 30 },
          { path: "app", type: "tree" },
          { path: "app/rag.py", type: "blob", size: 60 },
          { path: "tests/test_rag.py", type: "blob", size: 50 },
          { path: "node_modules/left-pad/index.js", type: "blob", size: 10 },
          { path: "package-lock.json", type: "blob", size: 100 },
          { path: "logo.png", type: "blob", size: 100 },
          { path: "big.sql", type: "blob", size: 5_000_000 },
        ],
      };
    }
    if (path.startsWith("/repos/ada/ai-repo/contents/README.md")) return { encoding: "base64", content: b64("# ai-repo\nChapter notes") };
    if (path.startsWith("/repos/ada/ai-repo/contents/app/rag.py")) return { encoding: "base64", content: b64("def answer(): pass") };
    if (path.startsWith("/repos/ada/ai-repo/contents/tests/test_rag.py")) return { encoding: "base64", content: b64("def test_answer(): pass") };
    return null;
  };

  it("lists the files and reads the first few, README and tests first, without folders, locks, images or huge files", async () => {
    const { impl, seen } = fakeFetch(route);
    const evidence = await fetchGitHubRepoEvidence({ owner: "ada", repo: "ai-repo", branch: null, url: "x" }, { fetchImpl: impl });
    expect(evidence).not.toBeNull();
    expect(evidence!.url).toBe("https://github.com/ada/ai-repo");
    expect(evidence!.sha).toBe("treesha");
    expect(evidence!.filesSummary).toContain("- app/rag.py");
    expect(evidence!.filesSummary).not.toContain("node_modules");
    expect(evidence!.patches).toContain("--- README.md ---");
    expect(evidence!.patches).toContain("def test_answer(): pass");
    expect(evidence!.patches).not.toContain("left-pad");
    expect(evidence!.patches).not.toContain("logo.png");
    expect(evidence!.patches).not.toContain("big.sql");
    expect(seen.some((path) => path.includes("package-lock.json"))).toBe(false);
    // One call for the repository, one for the tree, one per file read: at most eight.
    expect(seen.length).toBeLessThanOrEqual(8);
  });

  it("reads the default branch as files when the branch link names it", async () => {
    const { impl } = fakeFetch(route);
    const evidence = await fetchGitHubRepoEvidence({ owner: "ada", repo: "ai-repo", branch: "main", url: "x" }, { fetchImpl: impl });
    expect(evidence!.url).toBe("https://github.com/ada/ai-repo/tree/main");
    expect(evidence!.patches).toContain("--- README.md ---");
  });

  it("skips a file that holds binary bytes", async () => {
    const { impl } = fakeFetch((path) => {
      if (path.startsWith("/repos/ada/ai-repo/contents/app/rag.py")) return { encoding: "base64", content: Buffer.from([0x00, 0x01, 0x02, 0x41]).toString("base64") };
      return route(path);
    });
    const evidence = await fetchGitHubRepoEvidence({ owner: "ada", repo: "ai-repo", branch: null, url: "x" }, { fetchImpl: impl });
    expect(evidence!.patches).not.toContain("--- app/rag.py ---");
    expect(evidence!.patches).toContain("--- README.md ---");
  });
});

describe("the grader with a repository or branch link", () => {
  const evidence = {
    url: "https://github.com/ada/ai-repo/tree/ch-3-5",
    sha: "c3",
    message: "Branch ch-3-5 compared with main: 3 commit(s) ahead, 0 behind.",
    filesSummary: "- app/store.py (added, +40/-0)",
    patches: "--- app/store.py ---\n+class InMemoryVectorStore: pass",
    truncated: false,
  };
  const deps = (extra: Record<string, unknown>) => {
    let prompt = "";
    return {
      get prompt() {
        return prompt;
      },
      value: {
        apiKey: "sk-test",
        model: "google/gemini-3.5-flash-lite",
        gradeFn: async (input: Parameters<typeof buildShortAnswerGradePrompt>[0]) => {
          prompt = buildShortAnswerGradePrompt(input);
          return { correct: true, why: "ok" };
        },
        ...extra,
      },
    };
  };

  it("reads the branch when the link field holds a branch link", async () => {
    const fetchRepoFn = vi.fn(async () => evidence);
    const d = deps({ fetchRepoFn });
    const result = await gradeShortAnswerWithLlm({
      userId: "u",
      config,
      answer: "Done, 20 passed.",
      url: "https://github.com/ada/ai-repo/tree/ch-3-5",
      attempt: 1,
      deps: d.value,
    });
    expect(result.isCorrect).toBe(true);
    expect(fetchRepoFn).toHaveBeenCalledWith({ owner: "ada", repo: "ai-repo", branch: "ch-3-5", url: "https://github.com/ada/ai-repo/tree/ch-3-5" });
    expect(d.prompt).toContain("<github_commit url=");
    expect(d.prompt).toContain("3 commit(s) ahead");
    expect(d.prompt).toContain("--- app/store.py ---");
  });

  it("finds a repository link written in the answer text", async () => {
    const fetchRepoFn = vi.fn(async () => evidence);
    await gradeShortAnswerWithLlm({
      userId: "u",
      config,
      answer: "My work is at https://github.com/ada/ai-repo/tree/ch-3-5 and the tests pass.",
      attempt: 1,
      deps: deps({ fetchRepoFn }).value,
    });
    expect(fetchRepoFn).toHaveBeenCalledOnce();
  });

  it("prefers a commit link, and reads nothing when there is no link", async () => {
    const fetchRepoFn = vi.fn(async () => evidence);
    const fetchCommitFn = vi.fn(async () => evidence);
    await gradeShortAnswerWithLlm({
      userId: "u",
      config,
      answer: "Done",
      url: "https://github.com/ada/ai-repo/commit/f4a714ec3568a3f8d5426c946369bb2596677c7e",
      attempt: 1,
      deps: deps({ fetchRepoFn, fetchCommitFn }).value,
    });
    expect(fetchCommitFn).toHaveBeenCalledOnce();
    expect(fetchRepoFn).not.toHaveBeenCalled();

    await gradeShortAnswerWithLlm({ userId: "u", config, answer: "No link here", attempt: 1, deps: deps({ fetchRepoFn, fetchCommitFn }).value });
    expect(fetchRepoFn).not.toHaveBeenCalled();
  });

  it("grades on the words alone when the repository cannot be read", async () => {
    const d = deps({ fetchRepoFn: async () => null });
    const result = await gradeShortAnswerWithLlm({
      userId: "u",
      config,
      answer: "Done",
      url: "https://github.com/ada/private-repo",
      attempt: 1,
      deps: d.value,
    });
    expect(result.isCorrect).toBe(true);
    expect(d.prompt).not.toContain("<github_commit url=");
  });
});
