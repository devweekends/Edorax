-- CreateEnum
CREATE TYPE "ReviewDigestFrequency" AS ENUM ('OFF', 'WEEKLY', 'THREE_PER_WEEK', 'DAILY');

-- CreateTable
CREATE TABLE "ReviewDigestPreference" (
    "userId" TEXT NOT NULL,
    "frequency" "ReviewDigestFrequency" NOT NULL DEFAULT 'WEEKLY',
    "itemsPerEmail" INTEGER NOT NULL DEFAULT 5,
    "sendHourLocal" INTEGER NOT NULL DEFAULT 8,
    "includeCode" BOOLEAN NOT NULL DEFAULT false,
    "lastSentLocalDay" VARCHAR(10),
    "lastSentAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewDigestPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "ReviewDigestItemState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemKey" VARCHAR(160) NOT NULL,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3),
    "nextDueAt" TIMESTAMP(3),
    "discardedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewDigestItemState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReviewDigestPreference_frequency_pausedAt_idx" ON "ReviewDigestPreference"("frequency", "pausedAt");

-- CreateIndex
CREATE INDEX "ReviewDigestItemState_userId_discardedAt_nextDueAt_idx" ON "ReviewDigestItemState"("userId", "discardedAt", "nextDueAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewDigestItemState_userId_itemKey_key" ON "ReviewDigestItemState"("userId", "itemKey");

-- AddForeignKey
ALTER TABLE "ReviewDigestPreference" ADD CONSTRAINT "ReviewDigestPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewDigestItemState" ADD CONSTRAINT "ReviewDigestItemState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
