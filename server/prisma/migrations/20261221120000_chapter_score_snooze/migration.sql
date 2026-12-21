-- CreateTable
CREATE TABLE "ChapterScoreSnooze" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChapterScoreSnooze_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChapterScoreSnooze_userId_chapterId_key" ON "ChapterScoreSnooze"("userId", "chapterId");

-- CreateIndex
CREATE INDEX "ChapterScoreSnooze_userId_courseId_createdAt_idx" ON "ChapterScoreSnooze"("userId", "courseId", "createdAt");

-- CreateIndex
CREATE INDEX "ChapterScoreSnooze_chapterId_idx" ON "ChapterScoreSnooze"("chapterId");

-- AddForeignKey
ALTER TABLE "ChapterScoreSnooze" ADD CONSTRAINT "ChapterScoreSnooze_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChapterScoreSnooze" ADD CONSTRAINT "ChapterScoreSnooze_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChapterScoreSnooze" ADD CONSTRAINT "ChapterScoreSnooze_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
