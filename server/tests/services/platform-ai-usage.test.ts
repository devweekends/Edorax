import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/db/prisma.js";
import { AiError } from "../../src/services/ai/openrouter.js";
import { providerDidNotBill, releasePlatformCall, reservePlatformCall, type PlatformLimits } from "../../src/services/ai/platform-usage.js";

const limits: PlatformLimits = {
  perUserDaily: 3,
  globalDaily: 1_000,
  userMessage: "user cap",
  globalMessage: "global cap",
};

describe("platform AI call caps", () => {
  const tag = `pac-${Date.now()}`;
  let userId = "";
  let otherId = "";

  beforeAll(async () => {
    userId = (await prisma.user.create({ data: { email: `a-${tag}@test.local`, name: "A", role: "MENTEE" } })).id;
    otherId = (await prisma.user.create({ data: { email: `b-${tag}@test.local`, name: "B", role: "MENTEE" } })).id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
  });

  it("lets exactly the daily number through, even when the requests arrive together", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => reservePlatformCall({ userId, feature: "short-answer", limits }))
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(5);
    expect(rejected[0]!.reason).toMatchObject({ statusCode: 429, code: "AI_USER_DAILY_CAP", message: "user cap" });
  });

  it("counts each feature on its own", async () => {
    await expect(reservePlatformCall({ userId, feature: "help-reply", limits })).resolves.toEqual(expect.any(String));
  });

  it("stops everyone once the platform-wide cap is reached", async () => {
    const used = await prisma.platformAiCall.count({ where: { feature: "short-answer" } });
    await expect(
      reservePlatformCall({ userId: otherId, feature: "short-answer", limits: { ...limits, globalDaily: used } })
    ).rejects.toMatchObject({ statusCode: 503, code: "AI_DAILY_CAP" });
  });

  it("applies the per-minute limit", async () => {
    const minute = { ...limits, perUserDaily: 100, perMinute: 1 };
    await reservePlatformCall({ userId: otherId, feature: "help-reply", limits: minute });
    await expect(reservePlatformCall({ userId: otherId, feature: "help-reply", limits: minute })).rejects.toMatchObject({ statusCode: 429, code: "RATE_LIMITED" });
  });

  it("frees a slot when a call is released", async () => {
    const id = await reservePlatformCall({ userId: otherId, feature: "short-answer", limits });
    const before = await prisma.platformAiCall.count({ where: { userId: otherId, feature: "short-answer" } });
    await releasePlatformCall(id);
    expect(await prisma.platformAiCall.count({ where: { userId: otherId, feature: "short-answer" } })).toBe(before - 1);
  });

  it("treats only refusals before any work as not billed", () => {
    expect(providerDidNotBill(new AiError("AI_RATE_LIMITED"))).toBe(true);
    expect(providerDidNotBill(new AiError("AI_KEY_INVALID"))).toBe(true);
    expect(providerDidNotBill(new AiError("AI_BAD_OUTPUT"))).toBe(false);
    expect(providerDidNotBill(new AiError("AI_PROVIDER_TIMEOUT"))).toBe(false);
    expect(providerDidNotBill(new Error("anything"))).toBe(false);
  });
});
