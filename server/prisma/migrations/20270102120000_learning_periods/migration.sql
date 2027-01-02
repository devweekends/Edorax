CREATE TABLE "LearningPeriod" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "activatedBy" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "grant" INTEGER NOT NULL CHECK ("grant" > 0),
  "lessonCost" INTEGER NOT NULL CHECK ("lessonCost" > 0),
  "tutorCost" INTEGER NOT NULL CHECK ("tutorCost" > 0),
  CHECK ("endsAt" > "startsAt")
);
CREATE UNIQUE INDEX "LearningPeriod_userId_requestId_key" ON "LearningPeriod"("userId", "requestId");
CREATE INDEX "LearningPeriod_userId_endsAt_idx" ON "LearningPeriod"("userId", "endsAt");
