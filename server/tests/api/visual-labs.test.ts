import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/db/prisma.js";
import { createSession } from "../../src/services/auth/session.js";
import { XP_AMOUNTS } from "../../src/shared/gamification/xp.js";
import { VISUAL_LAB_SNAPSHOT_MAX_BYTES } from "../../src/shared/api/visual-labs.js";

const app = createApp();
const tag = randomUUID().slice(0, 8);
const slug = "hld-visual-url-shortener";
const secondSlug = "net-lab-fix-office";

let userId = "";
let otherId = "";
let auth: Record<string, string> = {};
let otherAuth: Record<string, string> = {};
const initialXpFlag = env.GAMIFICATION_XP;

async function makeUser(name: string) {
  const user = await prisma.user.create({
    data: { email: `${name}-${tag}@test.local`, name, role: "MENTEE", emailVerified: new Date() },
  });
  return {
    id: user.id,
    auth: { Authorization: `Bearer ${(await createSession(user.id)).sessionToken}` },
  };
}

beforeAll(async () => {
  ({ id: userId, auth } = await makeUser("vlab-a"));
  ({ id: otherId, auth: otherAuth } = await makeUser("vlab-b"));
});

afterEach(() => {
  env.GAMIFICATION_XP = initialXpFlag;
});

afterAll(async () => {
  await prisma.xpEntry.deleteMany({ where: { userId: { in: [userId, otherId] } } });
  await prisma.visualLabProgress.deleteMany({ where: { userId: { in: [userId, otherId] } } });
  await prisma.session.deleteMany({ where: { userId: { in: [userId, otherId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
});

describe("/api/v1/visual-labs/progress", () => {
  it("requires an authenticated user", async () => {
    expect((await request(app).get("/api/v1/visual-labs/progress")).status).toBe(401);
    expect((await request(app).get(`/api/v1/visual-labs/progress/${slug}`)).status).toBe(401);
    expect(
      (
        await request(app)
          .put(`/api/v1/visual-labs/progress/${slug}`)
          .send({ passed: false, checksPassed: 1, checksTotal: 5 })
      ).status
    ).toBe(401);
  });

  it("starts empty, saves partial work with a snapshot, and isolates users", async () => {
    const emptyList = await request(app).get("/api/v1/visual-labs/progress").set(auth);
    expect(emptyList.status).toBe(200);
    expect(emptyList.body.data).toEqual({ progress: {} });

    const emptyDetail = await request(app).get(`/api/v1/visual-labs/progress/${slug}`).set(auth);
    expect(emptyDetail.status).toBe(200);
    expect(emptyDetail.body.data).toEqual({ progress: null });

    const snapshot = { version: 1, board: { nodes: [{ id: "client", kind: "client", x: 0, y: 0 }], edges: [] } };
    const saved = await request(app)
      .put(`/api/v1/visual-labs/progress/${slug}`)
      .set(auth)
      .send({ passed: false, checksPassed: 2, checksTotal: 5, designSnapshot: snapshot });

    expect(saved.status).toBe(200);
    expect(saved.body.data.xpAwarded).toBe(0);
    expect(saved.body.data.progress).toMatchObject({
      labSlug: slug,
      passed: false,
      checksPassed: 2,
      checksTotal: 5,
      passedAt: null,
      designSnapshot: snapshot,
    });

    const list = await request(app).get("/api/v1/visual-labs/progress").set(auth);
    expect(list.body.data.progress[slug]).toMatchObject({
      labSlug: slug,
      passed: false,
      checksPassed: 2,
      checksTotal: 5,
      passedAt: null,
    });
    expect(list.body.data.progress[slug].designSnapshot).toBeUndefined();

    const otherList = await request(app).get("/api/v1/visual-labs/progress").set(otherAuth);
    expect(otherList.body.data.progress).toEqual({});
  });

  it("awards XP once on first pass and keeps passed status across later failing experiments", async () => {
    env.GAMIFICATION_XP = true;

    const firstPass = await request(app)
      .put(`/api/v1/visual-labs/progress/${slug}`)
      .set(auth)
      .send({
        passed: true,
        checksPassed: 5,
        checksTotal: 5,
        designSnapshot: { version: 1, board: { nodes: [], edges: [] }, load: 2000 },
      });

    expect(firstPass.status).toBe(200);
    expect(firstPass.body.data.xpAwarded).toBe(XP_AMOUNTS.visual_lab_passed);
    expect(firstPass.body.data.progress.passed).toBe(true);
    expect(firstPass.body.data.progress.passedAt).toEqual(expect.any(String));
    const passedAt = firstPass.body.data.progress.passedAt;

    const secondPass = await request(app)
      .put(`/api/v1/visual-labs/progress/${slug}`)
      .set(auth)
      .send({ passed: true, checksPassed: 5, checksTotal: 5 });

    expect(secondPass.status).toBe(200);
    expect(secondPass.body.data.xpAwarded).toBe(0);
    expect(secondPass.body.data.progress.passedAt).toBe(passedAt);

    const experimentSnapshot = { version: 1, board: { nodes: [], edges: [] }, load: 9999 };
    const experimentFail = await request(app)
      .put(`/api/v1/visual-labs/progress/${slug}`)
      .set(auth)
      .send({
        passed: false,
        checksPassed: 1,
        checksTotal: 5,
        designSnapshot: experimentSnapshot,
      });

    expect(experimentFail.status).toBe(200);
    expect(experimentFail.body.data.xpAwarded).toBe(0);
    expect(experimentFail.body.data.progress).toMatchObject({
      passed: true,
      checksPassed: 5,
      checksTotal: 5,
      passedAt,
      designSnapshot: experimentSnapshot,
    });

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { xpTotal: true } });
    expect(user?.xpTotal).toBe(XP_AMOUNTS.visual_lab_passed);
  });

  it("never marks passed when checksTotal is 0 or checksPassed is below checksTotal", async () => {
    env.GAMIFICATION_XP = true;

    const zeroChecks = await request(app)
      .put(`/api/v1/visual-labs/progress/${secondSlug}`)
      .set(auth)
      .send({ passed: true, checksPassed: 0, checksTotal: 0 });
    expect(zeroChecks.status).toBe(200);
    expect(zeroChecks.body.data.progress.passed).toBe(false);
    expect(zeroChecks.body.data.xpAwarded).toBe(0);

    const partial = await request(app)
      .put(`/api/v1/visual-labs/progress/${secondSlug}`)
      .set(auth)
      .send({ passed: true, checksPassed: 2, checksTotal: 3 });
    expect(partial.status).toBe(200);
    expect(partial.body.data.progress.passed).toBe(false);
    expect(partial.body.data.xpAwarded).toBe(0);
  });

  it("rejects unknown slugs, invalid counts, and oversized snapshots", async () => {
    expect((await request(app).get("/api/v1/visual-labs/progress/no-such-lab").set(auth)).status).toBe(404);
    expect(
      (
        await request(app)
          .put("/api/v1/visual-labs/progress/no-such-lab")
          .set(auth)
          .send({ passed: false, checksPassed: 0, checksTotal: 1 })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .put(`/api/v1/visual-labs/progress/${slug}`)
          .set(auth)
          .send({ passed: true, checksPassed: 6, checksTotal: 5 })
      ).status
    ).toBe(400);

    const hugeSnapshot = { version: 1, pad: "x".repeat(VISUAL_LAB_SNAPSHOT_MAX_BYTES + 100) };
    expect(
      (
        await request(app)
          .put(`/api/v1/visual-labs/progress/${slug}`)
          .set(auth)
          .send({ passed: false, checksPassed: 1, checksTotal: 5, designSnapshot: hugeSnapshot })
      ).status
    ).toBe(400);
  });
});
