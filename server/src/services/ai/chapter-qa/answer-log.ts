import type { Prisma } from "../../../generated/prisma/index.js";
import { prisma } from "../../../db/prisma.js";
import type { AnswerFeedbackInput, QuestionCategory, QuestionSignal } from "../../../shared/api/ai-quality.js";
import { NotFoundError } from "../../../utils/errors.js";
import { logger } from "../../../utils/logger.js";
import { categorizeQuestion, detectSignals, evaluateByRules, looksLikeDecline, questionHash } from "./analysis.js";

// Stores what the answer quality analytics need on the existing LearnerQuestion row (no second
// conversation table). Everything that happens after the learner has their answer is best effort:
// a failure here is logged and never reaches the learner. See docs/18-ai-answer-quality.mdx.

/** What is known about a question before the model is called. Written with the usage row. */
export type QuestionDetails = {
  question: string;
  category: QuestionCategory;
  signals: QuestionSignal[];
  questionHash: string | null;
  isFollowUp: boolean;
  followUpOfId: string | null;
};

export function describeQuestion(question: string, input: { isFollowUp: boolean; followUpOfId: string | null }): QuestionDetails {
  const text = question.trim();
  return {
    question: text,
    category: categorizeQuestion(text),
    signals: detectSignals(text),
    questionHash: questionHash(text),
    isFollowUp: input.isFollowUp,
    followUpOfId: input.followUpOfId,
  };
}

/**
 * The earlier exchange a follow-up refers to, when the browser named one that belongs to this learner and
 * chapter. An unknown or someone else's id is ignored, so it can never link to another learner's question.
 */
export async function resolveFollowUpParent(input: { userId: string; chapterId: string; previousId?: string }): Promise<string | null> {
  if (!input.previousId) return null;
  try {
    const row = await prisma.learnerQuestion.findFirst({
      where: { id: input.previousId, userId: input.userId, chapterId: input.chapterId },
      select: { id: true },
    });
    return row?.id ?? null;
  } catch (error) {
    logger.warn({ err: error }, "could not resolve follow-up parent");
    return null;
  }
}

/**
 * Save the answer, how long it took and the heuristic evaluation. Never throws. Latency is the time the
 * provider took to finish the whole answer, so it is comparable between streamed and single answers.
 */
export async function recordAnswer(
  id: string,
  input: { question: string; answer: string; latencyMs: number; model: string; declined: boolean }
): Promise<void> {
  try {
    const answer = input.answer.trim();
    const declined = input.declined || looksLikeDecline(answer);
    await prisma.learnerQuestion.update({
      where: { id },
      data: { answer, answerChars: answer.length, latencyMs: Math.max(0, Math.round(input.latencyMs)), model: input.model.slice(0, 120), declined },
    });
    const result = evaluateByRules({ question: input.question, answer, declined });
    const data = {
      relevance: result.relevance,
      completeness: result.completeness,
      clarity: result.clarity,
      flags: result.flags,
      rationale: result.rationale as Prisma.InputJsonValue,
    };
    await prisma.aiAnswerEvaluation.upsert({
      where: { questionId_evaluator: { questionId: id, evaluator: "RULE" } },
      create: { questionId: id, evaluator: "RULE", ...data },
      update: data,
    });
  } catch (error) {
    logger.warn({ err: error, questionId: id }, "could not record chapter answer details");
  }
}

/**
 * Save a learner's optional feedback on one of their own answers. Changing the rating replaces the
 * earlier one. A comment is kept only while the question's text is still stored, so feedback written
 * after retention never leaves learner text behind.
 */
export async function saveAnswerFeedback(input: {
  userId: string;
  chapterId: string;
  questionId: string;
  feedback: AnswerFeedbackInput;
}): Promise<void> {
  const row = await prisma.learnerQuestion.findFirst({
    where: { id: input.questionId, userId: input.userId, chapterId: input.chapterId },
    select: { id: true, contentPurgedAt: true },
  });
  if (!row) throw new NotFoundError("Question not found");

  const notHelpful = input.feedback.rating === "NOT_HELPFUL";
  const comment = input.feedback.comment?.trim();
  await prisma.learnerQuestion.update({
    where: { id: row.id },
    data: {
      feedbackRating: input.feedback.rating,
      feedbackReasons: notHelpful ? [...new Set(input.feedback.reasons ?? [])] : [],
      feedbackComment: comment && !row.contentPurgedAt ? comment : null,
      feedbackAt: new Date(),
    },
  });
}
