-- CreateTable
CREATE TABLE "visual_lab_progress" (
    "userId" TEXT NOT NULL,
    "labSlug" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "checksPassed" INTEGER NOT NULL DEFAULT 0,
    "checksTotal" INTEGER NOT NULL DEFAULT 0,
    "designSnapshot" JSONB,
    "passedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visual_lab_progress_pkey" PRIMARY KEY ("userId","labSlug")
);

-- CreateIndex
CREATE INDEX "visual_lab_progress_userId_passed_idx" ON "visual_lab_progress"("userId", "passed");

-- AddForeignKey
ALTER TABLE "visual_lab_progress" ADD CONSTRAINT "visual_lab_progress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
