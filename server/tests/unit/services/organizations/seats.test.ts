import { describe, expect, it, vi } from "vitest";

vi.mock("../../../../src/db/prisma.js", () => ({ prisma: {} }));
vi.mock("../../../../src/services/organizations/members.js", () => ({ requireOrganizationAdmin: vi.fn() }));
vi.mock("../../../../src/services/organizations/audit.js", () => ({ recordOrganizationEvent: vi.fn() }));

import { reserveClassMemberSeats } from "../../../../src/services/organizations/seats.js";

function fakeTx(input: { seats: number; roster: string[]; direct?: string[] }) {
  const created: unknown[] = [];
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ seats: input.seats }]),
    organizationSeatAssignment: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.classId === "class-1") {
          return [{ organizationId: "org-1", courseId: "course-1", assignedById: "admin-1" }];
        }
        if (where.userId) return (input.direct ?? []).map((userId) => ({ userId }));
        return [{ classId: "class-1" }];
      }),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(async ({ data }: { data: unknown }) => {
        created.push(data);
        return data;
      }),
    },
    teachingClassMember: {
      findMany: vi.fn().mockResolvedValue(input.roster.map((userId) => ({ userId }))),
    },
  };
  return { tx: tx as never, created };
}

describe("reserveClassMemberSeats", () => {
  it("admits the first learner into a 1-seat class (joiner does not count against themselves)", async () => {
    const { tx, created } = fakeTx({ seats: 1, roster: ["learner-1"] });
    await expect(reserveClassMemberSeats("learner-1", "class-1", tx)).resolves.toBe(true);
    expect(created).toHaveLength(1);
  });

  it("rejects when the only seat is taken by someone else", async () => {
    const { tx, created } = fakeTx({ seats: 1, roster: ["learner-1", "learner-2"] });
    await expect(reserveClassMemberSeats("learner-2", "class-1", tx)).resolves.toBe(false);
    expect(created).toHaveLength(0);
  });

  it("admits up to the seat count", async () => {
    const { tx } = fakeTx({ seats: 2, roster: ["learner-1", "learner-2"] });
    await expect(reserveClassMemberSeats("learner-2", "class-1", tx)).resolves.toBe(true);
  });
});
