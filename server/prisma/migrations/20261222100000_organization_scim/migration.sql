ALTER TABLE "SsoConnection" ADD COLUMN "scimTokenHash" TEXT;
CREATE UNIQUE INDEX "SsoConnection_scimTokenHash_key" ON "SsoConnection"("scimTokenHash");

CREATE TABLE "ScimUser" (
  "id" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "userName" TEXT NOT NULL,
  "externalId" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ScimUser_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ScimUser_connectionId_userId_key" ON "ScimUser"("connectionId", "userId");
CREATE UNIQUE INDEX "ScimUser_connectionId_userName_key" ON "ScimUser"("connectionId", "userName");
CREATE INDEX "ScimUser_userId_idx" ON "ScimUser"("userId");

ALTER TABLE "ScimUser" ADD CONSTRAINT "ScimUser_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "SsoConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScimUser" ADD CONSTRAINT "ScimUser_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
