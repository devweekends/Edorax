-- AI answer quality (docs/18-ai-answer-quality.mdx).
-- Extends LearnerQuestion instead of adding a second conversation table, and adds one table for evaluations.
-- Every new LearnerQuestion column is nullable or defaulted, so existing rows stay valid and the
-- usage limits that read this table are unaffected.

-- CreateEnum
CREATE TYPE "AiAnswerRating" AS ENUM ('HELPFUL', 'NOT_HELPFUL');

-- CreateEnum
CREATE TYPE "AiEvaluatorKind" AS ENUM ('RULE', 'AI', 'HUMAN');

-- AlterTable
ALTER TABLE "LearnerQuestion"
    ADD COLUMN "question" TEXT,
    ADD COLUMN "answer" TEXT,
    ADD COLUMN "category" VARCHAR(24),
    ADD COLUMN "signals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "questionHash" VARCHAR(64),
    ADD COLUMN "model" VARCHAR(120),
    ADD COLUMN "latencyMs" INTEGER,
    ADD COLUMN "answerChars" INTEGER,
    ADD COLUMN "declined" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "isFollowUp" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "followUpOfId" TEXT,
    ADD COLUMN "contentPurgedAt" TIMESTAMP(3),
    ADD COLUMN "feedbackRating" "AiAnswerRating",
    ADD COLUMN "feedbackReasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "feedbackComment" TEXT,
    ADD COLUMN "feedbackAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AiAnswerEvaluation" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "evaluator" "AiEvaluatorKind" NOT NULL,
    "relevance" INTEGER,
    "completeness" INTEGER,
    "clarity" INTEGER,
    "accuracy" INTEGER,
    "groundedness" VARCHAR(16),
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rationale" JSONB NOT NULL DEFAULT '{}',
    "model" VARCHAR(120),
    "reviewerId" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAnswerEvaluation_pkey" PRIMARY KEY ("id")
);

-- Verified accuracy is a human judgement only. Automatic evaluators can never write it, even by mistake.
ALTER TABLE "AiAnswerEvaluation"
    ADD CONSTRAINT "AiAnswerEvaluation_accuracy_human_only" CHECK ("accuracy" IS NULL OR "evaluator" = 'HUMAN'),
    ADD CONSTRAINT "AiAnswerEvaluation_scores_range" CHECK (
        ("relevance" IS NULL OR "relevance" BETWEEN 1 AND 5)
        AND ("completeness" IS NULL OR "completeness" BETWEEN 1 AND 5)
        AND ("clarity" IS NULL OR "clarity" BETWEEN 1 AND 5)
        AND ("accuracy" IS NULL OR "accuracy" BETWEEN 1 AND 5)
    );

-- CreateIndex
CREATE INDEX "LearnerQuestion_courseId_createdAt_idx" ON "LearnerQuestion"("courseId", "createdAt");

-- CreateIndex
CREATE INDEX "LearnerQuestion_chapterId_createdAt_idx" ON "LearnerQuestion"("chapterId", "createdAt");

-- CreateIndex
CREATE INDEX "LearnerQuestion_feedbackRating_createdAt_idx" ON "LearnerQuestion"("feedbackRating", "createdAt");

-- CreateIndex
CREATE INDEX "LearnerQuestion_questionHash_idx" ON "LearnerQuestion"("questionHash");

-- CreateIndex
CREATE UNIQUE INDEX "AiAnswerEvaluation_questionId_evaluator_key" ON "AiAnswerEvaluation"("questionId", "evaluator");

-- CreateIndex
CREATE INDEX "AiAnswerEvaluation_evaluator_createdAt_idx" ON "AiAnswerEvaluation"("evaluator", "createdAt");

-- AddForeignKey
ALTER TABLE "AiAnswerEvaluation" ADD CONSTRAINT "AiAnswerEvaluation_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "LearnerQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
