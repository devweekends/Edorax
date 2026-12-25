import type { Prisma } from "../../generated/prisma/index.js";
import { prisma } from "../../db/prisma.js";

type MembershipDb = Pick<Prisma.TransactionClient, "organizationMemberRemoval">;

export async function lockOrganizationMemberships(tx: Prisma.TransactionClient, organizationId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
}

export async function hasOrganizationRemoval(
  organizationId: string,
  userId: string,
  db: MembershipDb = prisma,
): Promise<boolean> {
  return Boolean(await db.organizationMemberRemoval.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { id: true },
  }));
}
