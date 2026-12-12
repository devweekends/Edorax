import type { Request, Response } from "express";
import { noContent, ok } from "../utils/responses.js";
import { submitChapterQuiz } from "../services/chapters/quiz-submit.js";
import { markChapterComplete } from "../services/progress/chapter-completion.js";
import { saveChecklistItem, saveLearningLogAnswers } from "../services/progress/learning-log.js";
import { listEarlierAnswers } from "../services/progress/earlier-answers.js";
import { saveHeadingNote } from "../services/chapters/heading-notes.js";
import {
  listChapterHighlights,
  createChapterHighlight,
  updateChapterHighlight,
  deleteChapterHighlight,
} from "../services/chapters/highlights.js";
import type { HighlightColor } from "../generated/prisma/index.js";
import { loadQuizChapterState } from "../services/chapters/quiz-state.js";
import { askAboutChapter, chapterQuestionStatus, streamAnswerAboutChapter } from "../services/ai/chapter-qa/service.js";
import { generateChapterDiagram } from "../services/ai/chapter-qa/diagram.js";
import { planChapterCheckpoints } from "../services/ai/chapter-qa/checkpoints.js";
import { checkPracticeQuiz, generatePracticeQuiz } from "../services/ai/chapter-qa/practice-quiz.js";
import {
  evaluateChapterTeachBack,
  generateChapterTeachBackPrompt,
} from "../services/ai/chapter-qa/teach-back.js";
import type {
  AskChapterBody,
  ChapterCheckpointsBody,
  ChapterDiagramBody,
  ChapterTeachBackEvaluateBody,
  ChapterTeachBackPromptBody,
  PracticeQuizCheckBody,
  PracticeQuizGenerateBody,
  QuizSubmitBody,
} from "../validations/chapters.js";

// POST /api/v1/chapters/:chapterId/quiz/submit
export async function submitQuiz(req: Request, res: Response) {
  const { answers } = req.body as QuizSubmitBody;
  const result = await submitChapterQuiz({ chapterId: req.params.chapterId as string, user: req.user, answers });
  ok(res, result);
}

// POST /api/v1/chapters/:chapterId/complete
export async function complete(req: Request, res: Response) {
  await markChapterComplete(req.params.chapterId as string, req.user!);
  noContent(res);
}

// PUT /api/v1/chapters/:chapterId/checklist/:itemId
export async function putChecklistItem(req: Request, res: Response) {
  const { chapterId, itemId } = req.params as { chapterId: string; itemId: string };
  const { checked } = req.body as { checked: boolean };
  await saveChecklistItem(req.user!, { chapterId, itemId, checked });
  noContent(res);
}

// PUT /api/v1/chapters/:chapterId/learning-log
export async function putLearningLog(req: Request, res: Response) {
  const { answers } = req.body as { answers: Record<string, string> };
  ok(res, await saveLearningLogAnswers(req.user!, { chapterId: req.params.chapterId as string, answers }));
}

// GET /api/v1/chapters/:chapterId/earlier-answers
export async function getEarlierAnswers(req: Request, res: Response) {
  ok(res, await listEarlierAnswers(req.user!, req.params.chapterId as string));
}

// PUT /api/v1/chapters/:chapterId/notes/:headingId
export async function putHeadingNote(req: Request, res: Response) {
  const { chapterId, headingId } = req.params as { chapterId: string; headingId: string };
  const { body } = req.body as { body: string };
  ok(res, await saveHeadingNote(req.user!, { chapterId, headingId, body }));
}

// GET /api/v1/chapters/:chapterId/highlights
export async function getHighlights(req: Request, res: Response) {
  const chapterId = req.params.chapterId as string;
  ok(res, await listChapterHighlights(req.user!, chapterId));
}

// POST /api/v1/chapters/:chapterId/highlights
export async function postHighlight(req: Request, res: Response) {
  const chapterId = req.params.chapterId as string;
  const body = req.body as {
    color?: HighlightColor;
    quote: string;
    prefix?: string;
    suffix?: string;
    occurrence?: number;
    note?: string;
  };
  ok(res, await createChapterHighlight(req.user!, { chapterId, ...body }));
}

// PATCH /api/v1/learner/highlights/:highlightId
export async function patchHighlight(req: Request, res: Response) {
  const highlightId = req.params.highlightId as string;
  const body = req.body as { color?: HighlightColor; note?: string | null };
  ok(res, await updateChapterHighlight(req.user!, highlightId, body));
}

// DELETE /api/v1/learner/highlights/:highlightId
export async function deleteHighlight(req: Request, res: Response) {
  const highlightId = req.params.highlightId as string;
  await deleteChapterHighlight(req.user!, highlightId);
  noContent(res);
}

// GET /api/v1/chapters/:chapterId/quiz
export async function quizState(req: Request, res: Response) {
  ok(res, await loadQuizChapterState(req.params.chapterId as string, req.user!.id));
}

// GET /api/v1/chapters/:chapterId/ask
export async function askStatus(req: Request, res: Response) {
  ok(res, await chapterQuestionStatus(req.params.chapterId as string, req.user));
}

// POST /api/v1/chapters/:chapterId/ask
export async function ask(req: Request, res: Response) {
  const { question, previous, stream, style, depth } = req.body as AskChapterBody;
  const input = { chapterId: req.params.chapterId as string, user: req.user, question, previous, style, depth };
  if (!stream) {
    ok(res, await askAboutChapter(input));
    return;
  }
  // A failure before the first byte still travels as the normal JSON envelope; after it, the text itself carries the failure.
  const streamed = await streamAnswerAboutChapter(input);
  res.status(200);
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  // no-transform keeps compression middleware (Next.js, proxies) from buffering the stream.
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("X-Questions-Remaining", String(streamed.remaining.remaining));
  res.setHeader("X-Questions-Daily-Limit", String(streamed.remaining.dailyLimit));
  res.flushHeaders();
  await streamed.run((chunk) => res.write(chunk));
  res.end();
}

// POST /api/v1/chapters/:chapterId/practice-quiz
export async function generatePracticeQuizHandler(req: Request, res: Response) {
  const { count, focus, depth, excludePrompts } = req.body as PracticeQuizGenerateBody;
  ok(
    res,
    await generatePracticeQuiz({
      chapterId: req.params.chapterId as string,
      user: req.user,
      count,
      focus,
      depth,
      excludePrompts,
    })
  );
}

// POST /api/v1/chapters/:chapterId/diagram
export async function generateChapterDiagramHandler(req: Request, res: Response) {
  const { kind, focus, depth } = req.body as ChapterDiagramBody;
  ok(
    res,
    await generateChapterDiagram({
      chapterId: req.params.chapterId as string,
      user: req.user,
      kind,
      focus,
      depth,
    })
  );
}

// POST /api/v1/chapters/:chapterId/checkpoints
export async function planChapterCheckpointsHandler(req: Request, res: Response) {
  const { sentences, depth, preferredAction } = req.body as ChapterCheckpointsBody;
  ok(
    res,
    await planChapterCheckpoints({
      chapterId: req.params.chapterId as string,
      user: req.user,
      sentences,
      depth,
      preferredAction,
    })
  );
}

// POST /api/v1/chapters/:chapterId/teach-back/prompt
export async function generateChapterTeachBackPromptHandler(req: Request, res: Response) {
  const { topic, excerpt, depth } = req.body as ChapterTeachBackPromptBody;
  ok(
    res,
    await generateChapterTeachBackPrompt({
      chapterId: req.params.chapterId as string,
      user: req.user,
      topic,
      excerpt,
      depth,
    })
  );
}

// POST /api/v1/chapters/:chapterId/teach-back/evaluate
export async function evaluateChapterTeachBackHandler(req: Request, res: Response) {
  const { rubricToken, answer } = req.body as ChapterTeachBackEvaluateBody;
  ok(
    res,
    await evaluateChapterTeachBack({
      chapterId: req.params.chapterId as string,
      user: req.user,
      rubricToken,
      answer,
    })
  );
}

// POST /api/v1/chapters/:chapterId/practice-quiz/check
export async function checkPracticeQuizHandler(req: Request, res: Response) {
  const { answerToken, answers } = req.body as PracticeQuizCheckBody;
  ok(
    res,
    await checkPracticeQuiz({
      chapterId: req.params.chapterId as string,
      user: req.user,
      answerToken,
      answers,
    })
  );
}

