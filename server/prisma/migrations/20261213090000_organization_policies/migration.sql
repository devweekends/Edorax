CREATE TYPE "OrganizationJoinMode" AS ENUM ('INVITE_ONLY', 'APPROVAL_REQUIRED', 'DOMAIN_AUTO_JOIN');
CREATE TYPE "OrganizationFullSeatBehavior" AS ENUM ('REJECT', 'UNPAID_JOIN');
CREATE TYPE "OrganizationJoinRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "OrganizationPolicy" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "joinMode" "OrganizationJoinMode" NOT NULL DEFAULT 'DOMAIN_AUTO_JOIN',
    "instructorsCanCreateClasses" BOOLEAN NOT NULL DEFAULT true,
    "learnersCanJoinClasses" BOOLEAN NOT NULL DEFAULT true,
    "fullSeatBehavior" "OrganizationFullSeatBehavior" NOT NULL DEFAULT 'UNPAID_JOIN',
    "reportsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "csvExportsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "platformOverrides" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationPolicy_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrganizationPolicy_organizationId_key" ON "OrganizationPolicy"("organizationId");

CREATE TABLE "OrganizationPolicyRevision" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "actorId" TEXT,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationPolicyRevision_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrganizationPolicyRevision_policyId_version_key" ON "OrganizationPolicyRevision"("policyId", "version");
CREATE INDEX "OrganizationPolicyRevision_policyId_createdAt_idx" ON "OrganizationPolicyRevision"("policyId", "createdAt");

ALTER TABLE "OrganizationPolicy" ADD CONSTRAINT "OrganizationPolicy_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationPolicyRevision" ADD CONSTRAINT "OrganizationPolicyRevision_policyId_fkey"
FOREIGN KEY ("policyId") REFERENCES "OrganizationPolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "OrganizationJoinRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "OrganizationJoinRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,

    CONSTRAINT "OrganizationJoinRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrganizationJoinRequest_organizationId_userId_key" ON "OrganizationJoinRequest"("organizationId", "userId");
CREATE INDEX "OrganizationJoinRequest_organizationId_status_createdAt_idx" ON "OrganizationJoinRequest"("organizationId", "status", "createdAt");

ALTER TABLE "OrganizationJoinRequest" ADD CONSTRAINT "OrganizationJoinRequest_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrganizationJoinRequest" ADD CONSTRAINT "OrganizationJoinRequest_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
