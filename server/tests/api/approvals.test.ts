import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { createSession } from "../../src/services/auth/session.js";

// Multi-step approvals: a held action is applied only after enough *other* admins approve, and only once.

const app = createApp();
const tag = `apr-${Date.now()}`;
const names = ["owner", "a", "b", "c", "member"] as const;
type Name = (typeof names)[number];
const users = {} as Record<Name, { id: string; token: string }>;
let orgId = "";

const as = (who: Name) => ({ Authorization: `Bearer ${users[who].token}` });
const url = (path: string) => `/api/v1/organizations/${orgId}${path}`;
const roleOf = async (who: Name) =>
  (await prisma.organizationMember.findUniqueOrThrow({ where: { organizationId_userId: { organizationId: orgId, userId: users[who].id } } })).role;
const askRole = (role: "MENTOR" | "LEARNER") => request(app).patch(url(`/members/${users.member.id}`)).set(as("owner")).send({ role });
const decide = (who: Name, requestId: string, verdict: "APPROVE" | "REJECT" = "APPROVE") =>
  request(app).post(url(`/approvals/${requestId}/decision`)).set(as(who)).send({ verdict });

beforeAll(async () => {
  for (const who of names) {
    const user = await prisma.user.create({ data: { email: `${who}-${tag}@test.local`, name: who, role: "MENTEE", emailVerified: new Date() } });
    users[who] = { id: user.id, token: (await createSession(user.id)).sessionToken };
  }
  const org = await prisma.organization.create({
    data: {
      name: "Approvals org",
      slug: tag,
      type: "EDUCATION",
      members: { create: names.map((who) => ({ userId: users[who].id, role: who === "member" ? ("LEARNER" as const) : ("ADMIN" as const) })) },
    },
  });
  orgId = org.id;
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: orgId } });
  const ids = Object.values(users).map((user) => user.id);
  await prisma.session.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
});

describe("organization approval workflows", () => {
  const approvers = () => [users.owner.id, users.a.id, users.b.id, users.c.id];

  it("saves a new workflow directly", async () => {
    const res = await request(app).put(url("/approval-workflows/MEMBER_ROLE_CHANGE")).set(as("owner")).send({ enabled: true, requiredApprovals: 2, approverIds: approvers() });
    expect(res.status).toBe(200);
    expect(res.body.data.request).toBeNull();
  });

  it("holds the action, blocks self-approval and duplicates, and runs once", async () => {
    const held = await askRole("MENTOR");
    expect(held.status).toBe(202);
    const id = held.body.data.approvalRequest.id as string;
    expect(await roleOf("member")).toBe("LEARNER");

    expect((await askRole("MENTOR")).body.code).toBe("APPROVAL_ALREADY_PENDING");
    expect((await decide("owner", id)).body.code).toBe("APPROVAL_NOT_ALLOWED");
    expect((await request(app).get(url("/approvals")).set(as("member"))).status).toBe(403);

    expect((await decide("a", id)).body.data.status).toBe("PENDING");
    expect((await decide("a", id)).body.code).toBe("APPROVAL_ALREADY_DECIDED");

    const both = await Promise.all([decide("b", id), decide("c", id)]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await roleOf("member")).toBe("MENTOR");
    expect(await prisma.organizationAuditEvent.count({ where: { organizationId: orgId, action: "approval.executed" } })).toBe(1);
  });

  it("applies nothing after a rejection or an expiry", async () => {
    const rejected = (await askRole("LEARNER")).body.data.approvalRequest.id as string;
    expect((await decide("a", rejected, "REJECT")).body.data.status).toBe("REJECTED");

    const stale = (await askRole("LEARNER")).body.data.approvalRequest.id as string;
    await prisma.approvalRequest.update({ where: { id: stale }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await decide("a", stale)).body.code).toBe("APPROVAL_EXPIRED");
    expect(await roleOf("member")).toBe("MENTOR");
  });

  it("needs approval to turn a workflow off", async () => {
    const res = await request(app).put(url("/approval-workflows/MEMBER_ROLE_CHANGE")).set(as("owner")).send({ enabled: false, requiredApprovals: 2, approverIds: approvers() });
    expect(res.status).toBe(202);
    expect((await prisma.approvalWorkflow.findFirstOrThrow({ where: { organizationId: orgId } })).enabled).toBe(true);
  });
});
