import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

// The engine address is only known once the fake engine is listening, so the mocked env reads it lazily.
const engine = vi.hoisted(() => ({ url: "" as string | undefined }));
vi.mock("../../src/config/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    ...actual,
    env: new Proxy(actual.env, {
      get: (target, key) => {
        if (key === "ENGINE_URL") return engine.url;
        if (key === "ENGINE_API_TOKEN") return "test-engine-token";
        return Reflect.get(target, key);
      },
    }),
  };
});

import type * as EnvModule from "../../src/config/env.js";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { createSession } from "../../src/services/auth/session.js";

// The AI course builder routes. A small fake engine records what the platform sends it, so the
// tests can show that the platform (not the browser) decides whose area a call runs in, that only
// instructors get in, and that engine failures reach the browser as plain messages.

const app = createApp();
const URL = "/api/v1/teach/ai-builder";
const RUN = randomUUID();

type Seen = { method: string; path: string; headers: http.IncomingHttpHeaders; body: string };
let seen: Seen[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: [] };
let fakeEngine: http.Server;

const createdUsers: string[] = [];
const createdOrgs: string[] = [];

async function makeUser(label: string, role: "MENTOR" | "MENTEE") {
  const user = await prisma.user.create({
    data: { email: `${label}-${randomUUID().slice(0, 8)}@test.local`, name: label, role, emailVerified: new Date() },
  });
  createdUsers.push(user.id);
  const token = (await createSession(user.id, randomBytes(32).toString("hex"))).sessionToken;
  return { user, auth: { Authorization: `Bearer ${token}` } };
}

beforeAll(async () => {
  fakeEngine = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      seen.push({ method: req.method ?? "", path: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => fakeEngine.listen(0, "127.0.0.1", resolve));
  engine.url = `http://127.0.0.1:${(fakeEngine.address() as AddressInfo).port}`;
});

beforeEach(() => {
  seen = [];
  reply = { status: 200, body: [] };
  engine.url = `http://127.0.0.1:${(fakeEngine.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => fakeEngine.close(resolve));
  await prisma.course.deleteMany({ where: { mentorId: { in: createdUsers } } });
  await prisma.organization.deleteMany({ where: { id: { in: createdOrgs } } });
  await prisma.session.deleteMany({ where: { userId: { in: createdUsers } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUsers } } });
});

describe("AI course builder access", () => {
  it("asks for a sign-in", async () => {
    expect((await request(app).get(`${URL}/runs`)).status).toBe(401);
  });

  it("is closed to learners", async () => {
    const learner = await makeUser("learner", "MENTEE");
    const res = await request(app).get(`${URL}/runs`).set(learner.auth);
    expect(res.status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it("reports the builder as off when no engine is set up", async () => {
    const mentor = await makeUser("mentor-off", "MENTOR");
    engine.url = undefined;
    const res = await request(app).get(`${URL}/status`).set(mentor.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ enabled: false, scope: null });
    const run = await request(app).get(`${URL}/runs`).set(mentor.auth);
    expect(run.status).toBe(503);
    expect(run.body.code).toBe("AI_BUILDER_NOT_CONFIGURED");
  });
});

describe("whose area the engine call runs in", () => {
  it("uses a personal area for an instructor with no organization, and sends the shared token", async () => {
    const mentor = await makeUser("solo", "MENTOR");
    await request(app).get(`${URL}/runs`).set(mentor.auth);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.headers["x-org-id"]).toBe(`user:${mentor.user.id}`);
    expect(seen[0]!.headers.authorization).toBe("Bearer test-engine-token");
  });

  it("uses the organization the user mentors", async () => {
    const mentor = await makeUser("org-mentor", "MENTOR");
    const org = await prisma.organization.create({ data: { slug: `ab-${randomUUID().slice(0, 8)}`, name: "Builder Org" } });
    createdOrgs.push(org.id);
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: mentor.user.id, role: "MENTOR" } });
    await request(app).get(`${URL}/runs`).set(mentor.auth);
    expect(seen[0]!.headers["x-org-id"]).toBe(org.id);
  });

  it("ignores an organization the browser asks for", async () => {
    const mentor = await makeUser("spoof", "MENTOR");
    const victim = await prisma.organization.create({ data: { slug: `ab-${randomUUID().slice(0, 8)}`, name: "Victim Org" } });
    createdOrgs.push(victim.id);
    await request(app).get(`${URL}/runs?organizationId=${victim.id}`).set(mentor.auth).set("x-org-id", victim.id);
    expect(seen[0]!.headers["x-org-id"]).toBe(`user:${mentor.user.id}`);
  });

  it("does not use an organization where the user is only a learner", async () => {
    const mentor = await makeUser("learner-in-org", "MENTOR");
    const org = await prisma.organization.create({ data: { slug: `ab-${randomUUID().slice(0, 8)}`, name: "Other Org" } });
    createdOrgs.push(org.id);
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: mentor.user.id, role: "LEARNER" } });
    await request(app).get(`${URL}/runs`).set(mentor.auth);
    expect(seen[0]!.headers["x-org-id"]).toBe(`user:${mentor.user.id}`);
  });
});

describe("input checks and engine errors", () => {
  it("rejects a budget above the cap before anything reaches the engine", async () => {
    const mentor = await makeUser("budget", "MENTOR");
    const res = await request(app).post(`${URL}/intake/${RUN}/launch`).set(mentor.auth).send({ budgetUsd: 100000 });
    expect(res.status).toBe(400);
    expect(seen).toHaveLength(0);
  });

  it("rejects ids that are not uuids and artifact paths that climb out", async () => {
    const mentor = await makeUser("paths", "MENTOR");
    expect((await request(app).get(`${URL}/runs/not-a-uuid`).set(mentor.auth)).status).toBe(400);
    expect((await request(app).get(`${URL}/runs/${RUN}/artifact`).query({ path: "../../etc/passwd" }).set(mentor.auth)).status).toBe(400);
    expect((await request(app).get(`${URL}/runs/${RUN}/artifact`).query({ path: "/etc/passwd" }).set(mentor.auth)).status).toBe(400);
    expect(seen).toHaveLength(0);
  });

  it("passes a refused source back as a message the instructor can read", async () => {
    const mentor = await makeUser("refused", "MENTOR");
    reply = { status: 422, body: { error: 'Link "http://10.0.0.1" points to a private address.' } };
    const res = await request(app).post(`${URL}/sources`).set(mentor.auth).send({ urls: ["http://10.0.0.1/x"] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("AI_BUILDER_SOURCE_REFUSED");
    expect(res.body.message).toContain("private address");
  });

  it("hides an engine crash behind a plain 502", async () => {
    const mentor = await makeUser("crash", "MENTOR");
    reply = { status: 500, body: { error: "relation \"runs\" does not exist" } };
    const res = await request(app).get(`${URL}/runs`).set(mentor.auth);
    expect(res.status).toBe(502);
    expect(res.body.message).not.toContain("relation");
  });

  it("answers 502 when the engine is not reachable", async () => {
    const mentor = await makeUser("down", "MENTOR");
    engine.url = "http://127.0.0.1:1";
    const res = await request(app).get(`${URL}/runs`).set(mentor.auth);
    expect(res.status).toBe(502);
    expect(res.body.code).toBe("AI_BUILDER_UNAVAILABLE");
  });

  it("does not import a course that is not finished", async () => {
    const mentor = await makeUser("import", "MENTOR");
    await prisma.user.update({ where: { id: mentor.user.id }, data: { zipImportEnabled: true } });
    reply = { status: 200, body: { id: RUN, status: "running" } };
    const res = await request(app).post(`${URL}/runs/${RUN}/import`).set(mentor.auth).send({});
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("AI_BUILDER_RUN_NOT_DONE");
    expect(seen.some((call) => call.path.endsWith("package.zip"))).toBe(false);
  });

  it("needs ZIP import to be enabled for the account before it fetches the package", async () => {
    const mentor = await makeUser("no-zip", "MENTOR");
    const res = await request(app).post(`${URL}/runs/${RUN}/import`).set(mentor.auth).send({});
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("ZIP_IMPORT_DISABLED");
    expect(seen).toHaveLength(0);
  });
});

describe("what the chat is told about the instructor", () => {
  it("sends the instructor's name and their existing course titles with the first message", async () => {
    const mentor = await makeUser("context", "MENTOR");
    await prisma.course.create({ data: { slug: `ctx-${randomUUID().slice(0, 8)}`, title: "Docker for Beginners", status: "DRAFT", mentorId: mentor.user.id } });
    reply = { status: 201, body: { id: RUN, topic: "Git" } };
    const res = await request(app).post(`${URL}/intake`).set(mentor.auth).send({ topic: "Git for juniors", grounding: "open" });
    expect(res.status).toBe(201);
    const sent = JSON.parse(seen[0]!.body) as { context: { instructorName: string; existingCourses: string[]; organization?: string } };
    expect(sent.context.instructorName).toBe("context");
    expect(sent.context.existingCourses).toEqual(["Docker for Beginners"]);
    expect(sent.context.organization).toBeUndefined();
  });

  it("names the organization when the instructor builds for one", async () => {
    const mentor = await makeUser("ctx-org", "MENTOR");
    const org = await prisma.organization.create({ data: { slug: `ab-${randomUUID().slice(0, 8)}`, name: "Context Org" } });
    createdOrgs.push(org.id);
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: mentor.user.id, role: "MENTOR" } });
    reply = { status: 201, body: { id: RUN, topic: "Git" } };
    await request(app).post(`${URL}/intake`).set(mentor.auth).send({ topic: "Git for juniors", grounding: "open" });
    expect((JSON.parse(seen[0]!.body) as { context: { organization: string } }).context.organization).toBe("Context Org");
  });
});
