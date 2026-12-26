import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { hashPassword } from "../../src/services/auth/password.js";
import { createSession } from "../../src/services/auth/session.js";

const app = createApp();
const password = "correct horse battery";
const ids: string[] = [];

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `${label}-${Date.now()}@test.local`,
      name: "Sec Test",
      role: "MENTEE",
      emailVerified: new Date(),
      passwordHash: hashPassword(password),
    },
  });
  ids.push(user.id);
  return user;
}
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

let owner: Awaited<ReturnType<typeof makeUser>>;
let other: Awaited<ReturnType<typeof makeUser>>;

beforeAll(async () => {
  owner = await makeUser("owner");
  other = await makeUser("other");
});
afterAll(async () => {
  await prisma.verificationToken.deleteMany({ where: { identifier: { in: [`password-reset:${owner.email}`] } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
});

describe("sessions", () => {
  it("lists own sessions without tokens and cannot revoke another user's", async () => {
    const mine = await createSession(owner.id);
    const theirs = await createSession(other.id);

    const list = await request(app).get("/api/v1/auth/sessions").set(bearer(mine.sessionToken));
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain(mine.sessionToken);

    const res = await request(app).delete(`/api/v1/auth/sessions/${theirs.loginSessionId}`).set(bearer(mine.sessionToken));
    expect(res.status).toBe(404);
    expect(await prisma.session.count({ where: { id: theirs.loginSessionId } })).toBe(1);
  });
});

describe("trusted devices", () => {
  it("requires the password, and removal signs the device out", async () => {
    const a = await createSession(owner.id);
    const b = await createSession(owner.id);

    const refused = await request(app).post("/api/v1/auth/devices").set(bearer(a.sessionToken)).send({ password: "wrong" });
    expect(refused.status).toBe(400);

    const trusted = await request(app).post("/api/v1/auth/devices").set(bearer(a.sessionToken)).send({ password });
    expect(trusted.status).toBe(200);
    const device = await prisma.trustedDevice.findFirstOrThrow({ where: { userId: owner.id } });
    expect(device.tokenHash).not.toBe(trusted.body.data.deviceToken);

    const removed = await request(app).delete(`/api/v1/auth/devices/${device.id}`).set(bearer(b.sessionToken));
    expect(removed.status).toBe(204);
    const after = await request(app).get("/api/v1/auth/me").set(bearer(a.sessionToken));
    expect(after.status).toBe(401);
  });
});

describe("password reset", () => {
  it("works once, signs out every session and rejects expired links", async () => {
    const session = await createSession(owner.id);
    const identifier = `password-reset:${owner.email}`;
    const issue = async (expiresInMs: number) => {
      const token = randomBytes(32).toString("base64url");
      await prisma.verificationToken.create({
        data: { identifier, token: createHash("sha256").update(token).digest("hex"), expires: new Date(Date.now() + expiresInMs) },
      });
      return token;
    };
    const confirm = (token: string) =>
      request(app).post("/api/v1/auth/password-reset/confirm").send({ token, newPassword: "a brand new password" });

    expect((await confirm(await issue(-1000))).status).toBe(400);
    const token = await issue(60_000);
    expect((await confirm(token)).status).toBe(204);
    expect((await confirm(token)).status).toBe(400);
    expect((await request(app).get("/api/v1/auth/me").set(bearer(session.sessionToken))).status).toBe(401);
  });
});
