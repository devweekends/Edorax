CREATE TABLE "OrganizationMemberRemoval" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "removedById" TEXT,
    "removedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationMemberRemoval_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrganizationMemberRemoval_organizationId_userId_key"
ON "OrganizationMemberRemoval"("organizationId", "userId");
CREATE INDEX "OrganizationMemberRemoval_userId_idx"
ON "OrganizationMemberRemoval"("userId");

ALTER TABLE "OrganizationMemberRemoval"
ADD CONSTRAINT "OrganizationMemberRemoval_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrganizationMemberRemoval"
ADD CONSTRAINT "OrganizationMemberRemoval_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrganizationMemberRemoval"
ADD CONSTRAINT "OrganizationMemberRemoval_removedById_fkey"
FOREIGN KEY ("removedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OrganizationCreditPurchase"
ADD COLUMN "organizationShareId" TEXT,
ADD COLUMN "checkoutUrl" TEXT;

CREATE UNIQUE INDEX "OrganizationCreditPurchase_organizationShareId_key"
ON "OrganizationCreditPurchase"("organizationShareId");

ALTER TABLE "InstructorWithdrawal"
ADD COLUMN "refundedPaymentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
