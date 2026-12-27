import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  organizationCourseShare: { findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
  organizationCreditPurchase: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  organizationSeatPool: { upsert: vi.fn() },
  organization: { findUniqueOrThrow: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const polar = vi.hoisted(() => ({
  products: { create: vi.fn() },
  checkouts: { create: vi.fn() },
}));

vi.mock("../../../../src/db/prisma.js", () => ({ prisma: db }));
vi.mock("../../../../src/services/organizations/members.js", () => ({ requireOrganizationAdmin: vi.fn() }));
vi.mock("../../../../src/services/organizations/audit.js", () => ({ recordOrganizationEvent: vi.fn() }));
vi.mock("../../../../src/services/payments/polar.js", () => ({ getPolarClient: () => polar }));
vi.mock("../../../../src/config/env.js", () => ({ env: { APP_URL: "https://app.test" } }));

import { acceptShare } from "../../../../src/services/organizations/shares.js";

const share = {
  id: "share-1",
  courseId: "course-1",
  toOrganizationId: "org-recipient",
  status: "PENDING",
  pricingType: "PAID",
  priceCents: 1500,
  seats: 4,
  currency: "USD",
  course: { id: "course-1", title: "Shared course", status: "PUBLISHED" },
};

describe("accepting paid organization course shares", () => {
  let purchase: { id: string; status: string; checkoutUrl: string | null; checkoutId?: string; checkoutCreatedAt?: Date | null } | null;

  beforeEach(() => {
    vi.resetAllMocks();
    purchase = null;
    db.$transaction.mockImplementation(async (work: (tx: typeof db) => Promise<unknown>) => work(db));
    db.organizationCourseShare.findFirst.mockResolvedValue(share);
    db.organizationCreditPurchase.findUnique.mockImplementation(async () => purchase);
    db.organizationCreditPurchase.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      purchase = { id: "purchase-1", status: "PENDING", checkoutUrl: null, checkoutCreatedAt: null };
      expect(data).toMatchObject({ organizationShareId: share.id, amountCents: 6000, seatQuantity: 4 });
      return purchase;
    });
    db.organizationCreditPurchase.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      purchase = { ...purchase!, ...data } as typeof purchase;
      return purchase;
    });
    db.organization.findUniqueOrThrow.mockResolvedValue({ name: "Recipient", billingEmail: "billing@test.local" });
    polar.products.create.mockResolvedValue({ id: "product-1" });
    polar.checkouts.create.mockResolvedValue({ id: "checkout-1", url: "https://polar.test/checkout/1" });
  });

  it("reuses the persisted checkout and purchase on acceptance retries", async () => {
    const first = await acceptShare({ id: "admin-1" } as never, "org-recipient", "share-1");
    const retry = await acceptShare({ id: "admin-1" } as never, "org-recipient", "share-1");

    expect(first).toEqual({ url: "https://polar.test/checkout/1" });
    expect(retry).toEqual(first);
    expect(db.organizationCreditPurchase.create).toHaveBeenCalledTimes(1);
    expect(polar.products.create).toHaveBeenCalledTimes(1);
    expect(polar.checkouts.create).toHaveBeenCalledTimes(1);
    // Polar is called outside the claim transaction: the transaction already finished.
    expect(db.$transaction).toHaveBeenCalledTimes(2);
    expect(db.organizationCreditPurchase.update).toHaveBeenCalledTimes(2); // claim, then store checkout
  });

  it("creates a fresh checkout when the stored one is old", async () => {
    purchase = {
      id: "purchase-1",
      status: "PENDING",
      checkoutUrl: "https://polar.test/checkout/old",
      checkoutId: "checkout-old",
      checkoutCreatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    };
    const result = await acceptShare({ id: "admin-1" } as never, "org-recipient", "share-1");
    expect(result).toEqual({ url: "https://polar.test/checkout/1" });
    expect(polar.checkouts.create).toHaveBeenCalledTimes(1);
  });

  it("returns no checkout when the share is already accepted and paid", async () => {
    db.organizationCourseShare.findFirst.mockResolvedValue({ ...share, status: "ACCEPTED" });
    purchase = {
      id: "purchase-1",
      status: "PAID",
      checkoutUrl: "https://polar.test/checkout/old",
      checkoutCreatedAt: new Date(),
    };
    const result = await acceptShare({ id: "admin-1" } as never, "org-recipient", "share-1");
    expect(result).toEqual({ url: null });
    expect(polar.checkouts.create).not.toHaveBeenCalled();
  });
});
