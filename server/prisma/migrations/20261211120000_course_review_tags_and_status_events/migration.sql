-- Optional tapped reasons on a course review (keys from COURSE_REVIEW_TAGS).
-- The statements are idempotent, so a database that already has some of these objects
-- (for example one synced with `prisma db push` while developing) migrates cleanly.

-- AlterTable
ALTER TABLE "CourseRating" ADD COLUMN IF NOT EXISTS "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE IF NOT EXISTS "EnrollmentStatusEvent" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "fromStatus" "EnrollStatus",
    "toStatus" "EnrollStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnrollmentStatusEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EnrollmentStatusEvent_courseId_toStatus_createdAt_idx" ON "EnrollmentStatusEvent"("courseId", "toStatus", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EnrollmentStatusEvent_enrollmentId_createdAt_idx" ON "EnrollmentStatusEvent"("enrollmentId", "createdAt");

-- AddForeignKey
DO $$
BEGIN
    ALTER TABLE "EnrollmentStatusEvent" ADD CONSTRAINT "EnrollmentStatusEvent_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
