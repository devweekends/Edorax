import { afterAll, describe, expect, it, vi } from "vitest";

const sent: string[] = [];
vi.mock("../../src/services/email/send.js", () => ({
  appBaseUrl: () => "http://localhost:3000",
  emailConfigured: () => true,
  sendEmail: async (input: { text: string }) => {
    sent.push(input.text);
    return { sent: true, id: "test" };
  },
}));

const { prisma } = await import("../../src/db/prisma.js");
const { assertDeviceVerified } = await import("../../src/services/auth/devices.js");

let userId = "";
afterAll(async () => {
  await prisma.verificationToken.deleteMany({ where: { identifier: `device-code:${userId}` } });
  await prisma.user.deleteMany({ where: { id: userId } });
});

describe("new device verification", () => {
  it("asks for a single-use emailed code once the account has a trusted device", async () => {
    const user = await prisma.user.create({
      data: { email: `device-code-${Date.now()}@test.local`, name: "Code Test", role: "MENTEE" },
    });
    userId = user.id;

    // Nothing trusted yet: no extra step.
    await expect(assertDeviceVerified(user)).resolves.toBeUndefined();

    await prisma.trustedDevice.create({ data: { userId, tokenHash: "another-browser" } });
    await expect(assertDeviceVerified(user)).rejects.toMatchObject({ code: "DEVICE_CODE_REQUIRED" });

    const code = sent.at(-1)!.match(/\d{6}/)![0];
    await expect(assertDeviceVerified(user, undefined, "wrong")).rejects.toMatchObject({ code: "DEVICE_CODE_INVALID" });
    await expect(assertDeviceVerified(user, undefined, code)).resolves.toBeUndefined();
    await expect(assertDeviceVerified(user, undefined, code)).rejects.toMatchObject({ code: "DEVICE_CODE_INVALID" });
  });
});
