import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { createSession } from "../../src/services/auth/session.js";
import {
  CODESPACE_LABS,
  GRADE_WORKFLOW_PATH,
  GRADER_FILES,
  changedGraderFiles,
  codespaceGrade,
  parseRepo,
  publicCodespaceLab,
  reportableSteps,
  summariseGrade,
} from "../../src/services/shell-labs-codespaces.js";

const app = createApp();
const tag = randomUUID().slice(0, 8);
const slug = `cs-test-${tag}`;
let userId = "";
let otherId = "";
let auth: Record<string, string> = {};

const verifier = () => randomBytes(32).toString("base64url");
const challengeOf = (value: string) => createHash("sha256").update(value).digest("base64url");

const LAB = {
  slug,
  title: "Package management with apt and dpkg",
  machine: { name: "pkg1", image: "ubuntu:24.04" },
  setup: "echo secret-setup",
  steps: [
    { id: "install", goal: "Install it", body: "x", hints: [], checks: [{ id: "c1", label: "tree is installed", run: "dpkg -s tree", fail: "no" }], solution: "dpkg -i tree.deb", mistakes: [{ when: "true", say: "oops", repro: "true" }] },
    { id: "second", goal: "Hold it", body: "x", hints: [], checks: [{ id: "c2", label: "it is held", run: "apt-mark showhold", fail: "no" }], solution: "apt-mark hold tree" },
    { id: "read-the-verify", goal: "Read a line", body: "x", hints: [], quiz: { question: "?", options: ["a", "b"], answer: 0, why: "y" } },
  ],
};

async function makeUser(name: string) {
  const user = await prisma.user.create({ data: { email: `${name}-${tag}@test.local`, name, role: "MENTEE", emailVerified: new Date() } });
  return { id: user.id, auth: { Authorization: `Bearer ${(await createSession(user.id)).sessionToken}` } };
}

/** The whole connect flow, as the learner and the Codespace do it. */
async function connect(): Promise<string> {
  const v = verifier();
  const authorize = await request(app).post("/api/v1/shell-labs/codespaces/authorize").set(auth).send({ challenge: challengeOf(v), lab: slug });
  expect(authorize.status).toBe(200);
  const exchange = await request(app).post("/api/v1/shell-labs/codespaces/exchange").send({ code: authorize.body.data.code, verifier: v });
  expect(exchange.status).toBe(200);
  return exchange.body.data.token as string;
}

beforeAll(async () => {
  ({ id: userId, auth } = await makeUser("cs-a"));
  ({ id: otherId } = await makeUser("cs-b"));
  // A throwaway lab with its own slug, so a real lab in a developer's database is never touched.
  CODESPACE_LABS[slug] = { template: "edorax-test/lab-template" };
  await prisma.shellLab.create({ data: { slug, topic: "linux", level: "beginner", title: LAB.title, summary: "x", minutes: 1, position: 9998, active: true, contentHash: "x", data: LAB } });
});

afterAll(async () => {
  delete CODESPACE_LABS[slug];
  await prisma.shellLab.delete({ where: { slug } });
  await prisma.shellLabProgress.deleteMany({ where: { userId: { in: [userId, otherId] } } });
  await prisma.verificationToken.deleteMany({ where: { OR: [{ identifier: { contains: userId } }, { identifier: { contains: otherId } }] } });
  await prisma.session.deleteMany({ where: { userId: { in: [userId, otherId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
});

describe("Codespace labs: connect and report", () => {
  it("needs a signed-in learner to start a connection", async () => {
    const response = await request(app).post("/api/v1/shell-labs/codespaces/authorize").send({ challenge: challengeOf(verifier()), lab: slug });
    expect(response.status).toBe(401);
  });

  it("refuses a lab that does not run in a Codespace, and a bad challenge", async () => {
    const bad = await request(app).post("/api/v1/shell-labs/codespaces/authorize").set(auth).send({ challenge: challengeOf(verifier()), lab: "linux-101" });
    expect(bad.status).toBe(404);
    const short = await request(app).post("/api/v1/shell-labs/codespaces/authorize").set(auth).send({ challenge: "short", lab: slug });
    expect(short.status).toBe(400);
  });

  it("swaps a code for a token once, and only with the verifier that made the challenge", async () => {
    const v = verifier();
    const { body } = await request(app).post("/api/v1/shell-labs/codespaces/authorize").set(auth).send({ challenge: challengeOf(v), lab: slug });
    const wrong = await request(app).post("/api/v1/shell-labs/codespaces/exchange").send({ code: body.data.code, verifier: verifier() });
    expect(wrong.status).toBe(400);
    const first = await request(app).post("/api/v1/shell-labs/codespaces/exchange").send({ code: body.data.code, verifier: v });
    expect(first.status).toBe(200);
    expect(first.body.data.lab).toBe(slug);
    const second = await request(app).post("/api/v1/shell-labs/codespaces/exchange").send({ code: body.data.code, verifier: v });
    expect(second.status).toBe(400);
  });

  it("an expired code is refused", async () => {
    const v = verifier();
    const { body } = await request(app).post("/api/v1/shell-labs/codespaces/authorize").set(auth).send({ challenge: challengeOf(v), lab: slug });
    await prisma.verificationToken.updateMany({ where: { identifier: { startsWith: `lab-code:${challengeOf(v)}:` } }, data: { expires: new Date(Date.now() - 1000) } });
    const exchange = await request(app).post("/api/v1/shell-labs/codespaces/exchange").send({ code: body.data.code, verifier: v });
    expect(exchange.status).toBe(400);
  });

  it("the token reports passed machine steps and adds to progress, never removes", async () => {
    const token = await connect();
    const report = (steps: unknown) => request(app).post("/api/v1/shell-labs/codespaces/report").set("Authorization", `Bearer ${token}`).send({ steps });
    const first = await report(["install"]);
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ lab: slug, steps: ["install"] });
    // A quiz step is answered on the page, so a Codespace cannot report it; unknown ids are dropped.
    const second = await report(["read-the-verify", "made-up"]);
    expect(second.body.data.steps).toEqual(["install"]);
    // Reporting nothing never clears what is saved.
    const empty = await report([]);
    expect(empty.body.data.steps).toEqual(["install"]);
    const saved = await prisma.shellLabProgress.findUnique({ where: { userId_labSlug: { userId, labSlug: slug } } });
    expect(saved?.steps).toEqual(["install"]);
  });

  it("two reports at the same moment keep both steps", async () => {
    await prisma.shellLabProgress.deleteMany({ where: { userId, labSlug: slug } });
    const token = await connect();
    const report = (steps: string[]) => request(app).post("/api/v1/shell-labs/codespaces/report").set("Authorization", `Bearer ${token}`).send({ steps });
    const answers = await Promise.all([report(["install"]), report(["second"]), report(["install", "second"]), report(["second"])]);
    expect(answers.every((answer) => answer.status === 200)).toBe(true);
    const saved = await prisma.shellLabProgress.findUnique({ where: { userId_labSlug: { userId, labSlug: slug } } });
    expect([...(saved?.steps ?? [])].sort()).toEqual(["install", "second"]);
    await prisma.shellLabProgress.deleteMany({ where: { userId, labSlug: slug } });
  });

  it("the report token opens nothing else", async () => {
    const token = await connect();
    const asSession = { Authorization: `Bearer ${token}` };
    expect((await request(app).get("/api/v1/shell-labs/progress").set(asSession)).status).toBe(401);
    expect((await request(app).get("/api/v1/auth/me").set(asSession)).status).toBe(401);
    expect((await request(app).post("/api/v1/shell-labs/codespaces/report").send({ steps: ["install"] })).status).toBe(401);
    expect((await request(app).post("/api/v1/shell-labs/codespaces/report").set("Authorization", "Bearer nope").send({ steps: ["install"] })).status).toBe(401);
  });

  it("a new connection replaces the old token, and the old one stops working", async () => {
    const old = await connect();
    const fresh = await connect();
    expect((await request(app).post("/api/v1/shell-labs/codespaces/report").set("Authorization", `Bearer ${old}`).send({ steps: [] })).status).toBe(401);
    expect((await request(app).post("/api/v1/shell-labs/codespaces/report").set("Authorization", `Bearer ${fresh}`).send({ steps: [] })).status).toBe(200);
  });

  it("an expired token is refused", async () => {
    const token = await connect();
    await prisma.verificationToken.updateMany({ where: { identifier: `lab-token:${userId}:${slug}` }, data: { expires: new Date(Date.now() - 1000) } });
    const response = await request(app).post("/api/v1/shell-labs/codespaces/report").set("Authorization", `Bearer ${token}`).send({ steps: ["install"] });
    expect(response.status).toBe(401);
  });

  it("the lab for the page has no check scripts, mistake scripts, solutions or setup", async () => {
    const response = await request(app).get(`/api/v1/shell-labs/codespaces/labs/${slug}`).set(auth);
    expect(response.status).toBe(200);
    const text = JSON.stringify(response.body);
    for (const secret of ["dpkg -i tree.deb", "dpkg -s tree", "apt-mark hold tree", "secret-setup", "repro"]) expect(text).not.toContain(secret);
    expect(response.body.data.template.repo).toBe(CODESPACE_LABS[slug]!.template);
    expect(response.body.data.lab.steps).toHaveLength(3);
  });

  it("keeps each learner's progress apart", async () => {
    const other = await prisma.shellLabProgress.findUnique({ where: { userId_labSlug: { userId: otherId, labSlug: slug } } });
    expect(other).toBeNull();
  });
});

describe("Codespace labs: helpers", () => {
  it("only machine steps can be reported", () => {
    expect([...reportableSteps(LAB as never)]).toEqual(["install", "second"]);
  });

  it("publicCodespaceLab strips what must stay on the server", () => {
    const text = JSON.stringify(publicCodespaceLab(LAB as never));
    for (const secret of ["dpkg -i tree.deb", "dpkg -s tree", "secret-setup", "repro", "oops"]) expect(text).not.toContain(secret);
  });

  it("reads a repository written as owner/name or as a link", () => {
    expect(parseRepo("ana/lab-pkg")).toEqual({ owner: "ana", repo: "lab-pkg" });
    expect(parseRepo("https://github.com/ana/lab-pkg.git")).toEqual({ owner: "ana", repo: "lab-pkg" });
    expect(parseRepo("not a repo")).toBeNull();
    expect(parseRepo("a/b/c")).toBeNull();
  });
});

describe("Codespace labs: the grade", () => {
  const sha = "a".repeat(40);
  const run = (over: Record<string, unknown> = {}) => ({ path: GRADE_WORKFLOW_PATH, status: "completed", conclusion: "success", html_url: "https://github.com/x/y/actions/runs/1", head_sha: sha, run_started_at: "2026-12-15T10:00:00Z", ...over });

  it("believes only the grading workflow on the submitted commit", () => {
    expect(summariseGrade([run()], sha)).toMatchObject({ state: "passed", commit: sha });
    expect(summariseGrade([run({ conclusion: "failure" })], sha).state).toBe("failed");
    expect(summariseGrade([run({ status: "in_progress", conclusion: null })], sha).state).toBe("pending");
    expect(summariseGrade([], sha).state).toBe("none");
    // A different workflow file (even one with a job of the same name) is not the grade.
    expect(summariseGrade([run({ path: ".github/workflows/always-green.yml" })], sha).state).toBe("none");
    expect(summariseGrade([run({ head_sha: "b".repeat(40) })], sha).state).toBe("none");
  });

  it("the latest run on the commit decides", () => {
    const older = run({ conclusion: "success", run_started_at: "2026-12-15T09:00:00Z" });
    const newer = run({ conclusion: "failure", run_started_at: "2026-12-15T11:00:00Z" });
    expect(summariseGrade([older, newer], sha).state).toBe("failed");
  });

  it("spots a repository whose grading files differ from the template's", () => {
    const template = Object.fromEntries(GRADER_FILES.map((path) => [path, `template ${path}`]));
    expect(changedGraderFiles({ ...template }, template)).toEqual([]);
    expect(changedGraderFiles({ ...template, "lab/grade.py": "exit(0)" }, template)).toEqual(["lab/grade.py"]);
    expect(changedGraderFiles({ ...template, "lab/lab.yaml": null }, template)).toEqual(["lab/lab.yaml"]);
  });

  /** A GitHub that answers from a table, so no network is used. */
  function github(table: { repo?: object | null; branch?: object | null; runs?: object[]; learnerFiles?: Record<string, string>; templateFiles?: Record<string, string> }) {
    const templateFiles = table.templateFiles ?? Object.fromEntries(GRADER_FILES.map((path) => [path, `template ${path}`]));
    return (async (url: string) => {
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (url.includes("raw.githubusercontent.com")) {
        const [, , , owner, repo, , ...rest] = url.split("/");
        const path = rest.join("/");
        const files = `${owner}/${repo}` === CODESPACE_LABS[slug]!.template ? templateFiles : (table.learnerFiles ?? templateFiles);
        return path in files ? new Response(files[path]!) : new Response("", { status: 404 });
      }
      if (url.includes("/branches/submission")) return table.branch === null ? json({}, 404) : json(table.branch ?? { commit: { sha } });
      if (url.includes("/actions/runs")) return json({ workflow_runs: table.runs ?? [] });
      return table.repo === null ? json({}, 404) : json(table.repo ?? { private: false, fork: false });
    }) as unknown as typeof fetch;
  }

  it("walks the whole read: none, then pending, then passed", async () => {
    const ask = (table: Parameters<typeof github>[0]) => codespaceGrade(slug, "ana/lab-pkg", { fetchImpl: github(table) });
    expect((await ask({ repo: null })).state).toBe("none");
    expect(await ask({ repo: { private: true } })).toMatchObject({ state: "none", message: expect.stringContaining("Private") });
    expect(await ask({ branch: null })).toMatchObject({ state: "none", message: expect.stringContaining("lab submit") });
    expect((await ask({ runs: [run({ status: "queued", conclusion: null })] })).state).toBe("pending");
    expect((await ask({ runs: [run()] })).state).toBe("passed");
  });

  it("refuses a green run when the learner changed the grader", async () => {
    const learnerFiles = Object.fromEntries(GRADER_FILES.map((path) => [path, `template ${path}`]));
    learnerFiles["lab/grade.py"] = "import sys; sys.exit(0)";
    const result = await codespaceGrade(slug, "ana/lab-pkg", { fetchImpl: github({ learnerFiles, runs: [run()] }) });
    expect(result).toEqual({ state: "changed", files: ["lab/grade.py"] });
  });

  it("refuses a repository name that is not owner/name", async () => {
    await expect(codespaceGrade(slug, "nonsense", { fetchImpl: github({}) })).rejects.toThrow(/owner\/name/);
  });
});
