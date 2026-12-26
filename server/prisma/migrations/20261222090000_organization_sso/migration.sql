CREATE TYPE "SsoProvider" AS ENUM ('GOOGLE', 'ENTRA');

CREATE TABLE "SsoConnection" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "provider" "SsoProvider" NOT NULL,
  "clientId" TEXT NOT NULL,
  "secretCiphertext" TEXT NOT NULL,
  "secretIv" TEXT NOT NULL,
  "secretAuthTag" TEXT NOT NULL,
  "tenantId" TEXT,
  "domain" TEXT NOT NULL,
  "domainToken" TEXT NOT NULL,
  "domainVerifiedAt" TIMESTAMP(3),
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "defaultRole" "OrganizationRole" NOT NULL DEFAULT 'LEARNER',
  "roleMappings" JSONB NOT NULL DEFAULT '{}',
  "lastSuccessAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SsoConnection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SsoIdentity" (
  "id" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastLoginAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SsoIdentity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SsoConnection_organizationId_key" ON "SsoConnection"("organizationId");
CREATE INDEX "SsoConnection_domain_idx" ON "SsoConnection"("domain");
-- Only one organization can hold a verified domain.
CREATE UNIQUE INDEX "SsoConnection_verified_domain_key" ON "SsoConnection"("domain") WHERE "domainVerifiedAt" IS NOT NULL;
CREATE UNIQUE INDEX "SsoIdentity_connectionId_subject_key" ON "SsoIdentity"("connectionId", "subject");
CREATE INDEX "SsoIdentity_userId_idx" ON "SsoIdentity"("userId");

ALTER TABLE "SsoConnection" ADD CONSTRAINT "SsoConnection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SsoIdentity" ADD CONSTRAINT "SsoIdentity_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "SsoConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SsoIdentity" ADD CONSTRAINT "SsoIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
