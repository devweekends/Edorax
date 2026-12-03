-- AlterTable
ALTER TABLE "User" ADD COLUMN     "firstRun" JSONB,
ADD COLUMN     "firstRunAt" TIMESTAMP(3);
