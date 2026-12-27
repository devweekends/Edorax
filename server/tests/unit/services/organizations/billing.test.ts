import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  organizationCreditPurchase: { findUnique: vi.fn(), updateMany: vi.fn() },
  organizationCourseShare: { findUnique: vi.fn(), updateMany: vi.fn() },
  organizationSeatPool: { upsert: vi.fn() },
  organization: { update: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const logger = vi.hoisted(() => ({ warn: vi.fn() }));

vi.mock("../../../../src/db/prisma.js", () => ({ prisma: db }));
vi.mock("../../../../src/services/organizations/audit.js", () => ({ recordOrganizationEvent: vi.fn() }));
vi.mock("../../../../src/utils/logger.js", () => ({ logger }));

import { fulfillCreditPurchase } from "../../../../src/services/organizations/billing.js";

const hook = { orderId: "order-1", checkoutId: "checkout-1", metadata: { organizationCreditPurchaseId: "purchase-1" } };

describe("paid share checkout fulfillment", () => {
  let purchase: Record<string, unknown>;
  let shareStatus: string;

  beforeEach(() => {
    vi.resetAllMocks();
    shareStatus = "PENDING";
    purchase = {
      id: "purchase-1",
      organizationId: "recipient-org",
      organizationShareId: "share-1",
      checkoutId: "checkout-1",
      kind: "SEATS",
      seatCourseId: "course-1",
      seatQuantity: 3,
      credits: 0,
      amountCents: 4500,
      status: "PENDING",
    };
    db.$transaction.mockImplementation(async (work: (tx: typeof db) => Promise<unknown>) => work(db));
    db.organizationCreditPurchase.findUnique.mockImplementation(async () => purchase);
    db.organizationCreditPurchase.updateMany.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      if (purchase.status !== "PENDING") return { count: 0 };
      purchase = { ...purchase, ...data };
      return { count: 1 };
    });
    db.organizationCourseShare.findUnique.mockImplementation(async () => ({ status: shareStatus }));
    db.organizationCourseShare.updateMany.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      if (shareStatus !== "PENDING") return { count: 0 };
      shareStatus = data.status as string;
      return { count: 1 };
    });
  });

  it("adds seats only once when Polar retries the paid webhook", async () => {
    await expect(fulfillCreditPurchase(hook)).resolves.toBe(true);
    await expect(fulfillCreditPurchase(hook)).resolves.toBe(false);

    expect(db.organizationSeatPool.upsert).toHaveBeenCalledTimes(1);
    expect(shareStatus).toBe("ACCEPTED");
    expect(purchase.status).toBe("PAID");
  });

  it("does not grant seats if the share was revoked before the checkout completed", async () => {
    shareStatus = "REVOKED";

    await expect(fulfillCreditPurchase(hook)).resolves.toBe(false);

    expect(db.organizationSeatPool.upsert).not.toHaveBeenCalled();
    expect(purchase.status).toBe("REFUND_REQUIRED");
    expect(logger.warn).toHaveBeenCalledWith(
      { purchaseId: "purchase-1", orderId: hook.orderId },
      expect.stringMatching(/manual refund reconciliation required/),
    );
  });
});
