import { currentPeriod } from "../../learning-subscription.js";
import { lessonProvider } from "./subscription.js";
import type Anthropic from "@anthropic-ai/sdk";
import { env, learnerQaAvailable } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import type { ChapterAskDepth, ChapterAskScope, ChapterAskStyle } from "../../../shared/api/chapters.js";
import { applyTokens, contentTokenValues } from "../../../shared/lib/content-tokens.js";
import { resolveCourseFamily } from "../../../shared/lib/course-tracks.js";
import type { ChapterQuestionAnswer, ChapterQuestionStatus } from "./types.js";
import type { SessionUser } from "../../../types/auth.js";
import { AppError, ForbiddenError, NotFoundError } from "../../../utils/errors.js";
import { logger } from "../../../utils/logger.js";
import { bypassProgressGatingForEmail } from "../../auth/seed-access.js";
import { requireBlockSubmissionAccess } from "../../enrollment/api-learn-access.js";
import { ChapterLockedError, assertChapterUnlocked } from "../../progress/gate.js";
import { AiError, createChatCompletion, type ChatMessage } from "../openrouter.js";
import { loadTutorPersonalizationForPrompt } from "../../learner/tutor-personalization.js";
import { readCourseAssistant } from "./assistant.js";
import { describeQuestion, recordAnswer, resolveFollowUpParent } from "./answer-log.js";
import { ANSWER_MAX_TOKENS, buildMessages, buildSystemPrompt, modelSettings, selectCourseContext, type PreviousTurn } from "./prompt.js";
import { upstreamErrorStatus } from "./provider.js";
import { recordTokens, releaseQuestion, remainingToday, reserveQuestion } from "./usage.js";

// Ask about this chapter: one short question, one short answer, grounded in the chapter's
// teaching text. Uses Anthropic, OpenRouter, or Gemini from server env; keys are never
// logged or returned. Upstream failures become one plain message; the provider's reply
// and error text stay on the server.

const NOT_AVAILABLE = "Chapter questions are not available right now.";
const TRY_LATER = "We could not answer that just now. Please try again in a moment.";
const DECLINED = "I can only help with this chapter, so I cannot answer that one. Ask me about the chapter instead.";

export type ChapterQaDeps = { client?: Pick<Anthropic, "messages">; fetchImpl?: typeof fetch };

/** The same checks blocks use: verified learner, enrolled, chapter unlocked. Quiz chapters never qualify. */
export async function loadAskableChapter(chapterId: string, user: SessionUser | undefined) {
  const chapter = await prisma.chapter.findUnique({
    where: { id: chapterId },
    select: {
      id: true,
      title: true,
      order: true,
      module: { select: { title: true, order: true } },
      courseId: true,
      readerMode: true,
      archivedAt: true,
      publishedAt: true,
      source: true,
      compiled: true,
      course: { select: { title: true, familySlug: true, variantFamily: true, assistant: true } },
    },
  });
  if (!chapter || chapter.archivedAt || !chapter.publishedAt) throw new NotFoundError("Chapter not found");
  if (chapter.readerMode === "QUIZ") throw new ForbiddenError(NOT_AVAILABLE, "QA_UNAVAILABLE");

  const enrollment = await requireBlockSubmissionAccess(chapter.courseId, user);
  const learner = user!;
  try {
    await assertChapterUnlocked({
      courseId: chapter.courseId,
      enrollmentId: enrollment.id,
      chapterId: chapter.id,
      bypassLocking: bypassProgressGatingForEmail(learner.email),
    });
  } catch (error) {
    if (error instanceof ChapterLockedError) {
      throw new ForbiddenError("This chapter is locked. Finish the previous chapter first.", "CHAPTER_LOCKED");
    }
    throw error;
  }
  return { chapter, enrollment, learner };
}

export async function chapterQuestionStatus(chapterId: string, user: SessionUser | undefined): Promise<ChapterQuestionStatus> {
  const retentionDays = env.LEARNER_QA_RETENTION_DAYS;
  if (!learnerQaAvailable && !(await currentPeriod(user?.id))) return { available: false, remaining: 0, dailyLimit: env.LEARNER_QA_DAILY_LIMIT, starters: [], retentionDays };
  const { chapter, learner } = await loadAskableChapter(chapterId, user);
  const { starters } = readCourseAssistant(chapter.course.assistant);
  return { available: true, ...(await remainingToday(learner.id)), starters: starters ?? [], retentionDays };
}

type Prepared = {
  chapterId: string;
  learnerId: string;
  reservation: string;
  systemPrompt: string;
  chatMessages: ChatMessage[];
  params: Anthropic.MessageCreateParamsNonStreaming;
  remaining: { remaining: number; dailyLimit: number };
};

export type AskInput = {
  chapterId: string;
  user: SessionUser | undefined;
  question: string;
  previous?: PreviousTurn;
  previousId?: string;
  style?: ChapterAskStyle;
  depth?: ChapterAskDepth;
  scope?: ChapterAskScope;
};

/** Access, limits and the model request, shared by the single and streaming paths. A question is reserved here. */
async function prepareQuestion(input: AskInput): Promise<Prepared> {
  if (!learnerQaAvailable && !(await currentPeriod(input.user?.id))) throw new AppError(NOT_AVAILABLE, 503, "QA_UNAVAILABLE");
  const { chapter, enrollment, learner } = await loadAskableChapter(input.chapterId, input.user);

  const family = resolveCourseFamily(chapter.course.familySlug, chapter.course.variantFamily);
  const source = applyTokens(chapter.compiled ?? chapter.source, contentTokenValues(family, enrollment.variantSlug));
  const scope = input.scope ?? "chapter";
  const courseContext = scope === "course"
    ? selectCourseContext({
        question: [input.previous?.question, input.question].filter(Boolean).join("\n"),
        currentChapterId: chapter.id,
        chapters: (await prisma.chapter.findMany({
          where: {
            courseId: chapter.courseId,
            publishedAt: { not: null },
            archivedAt: null,
            readerMode: { not: "QUIZ" },
          },
          orderBy: { order: "asc" },
            select: {
              id: true,
              title: true,
              order: true,
              summary: true,
              source: true,
              compiled: true,
              module: { select: { title: true, order: true } },
            },
        })).map((item) => ({
          ...item,
          source: applyTokens(item.compiled ?? item.source, contentTokenValues(family, enrollment.variantSlug)),
        })),
      })
    : null;
  const assistant = readCourseAssistant(chapter.course.assistant);
  const { promptBlock } = await loadTutorPersonalizationForPrompt(learner.id, {
    enrollmentId: enrollment.id,
    chapterId: chapter.id,
  });
  const systemPrompt = buildSystemPrompt({
    courseTitle: chapter.course.title,
    chapterTitle: chapter.title,
    chapterReference: chapter.module
      ? `Chapter ${chapter.module.order}.${String(chapter.order).padStart(2, "0")}: ${chapter.title}`
      : chapter.title,
    source,
    scope,
    courseOutline: courseContext?.outline,
    relatedChapters: courseContext?.related,
    guidance: assistant.guidance,
    style: input.style,
    depth: input.depth,
  });
  const messages = buildMessages(input.question, input.previous, promptBlock);

  // The text and labels travel with the usage row (see answer-log.ts). A follow-up is linked to its
  // earlier exchange only when that exchange is this learner's own.
  const followUpOfId = await resolveFollowUpParent({ userId: learner.id, chapterId: chapter.id, previousId: input.previousId });
  const details = describeQuestion(input.question, { isFollowUp: Boolean(input.previous), followUpOfId });

  const reservation = await reserveQuestion({ userId: learner.id, courseId: chapter.courseId, chapterId: chapter.id, details });
  try {
    return {
      chapterId: chapter.id,
      learnerId: learner.id,
      reservation,
      systemPrompt,
      chatMessages: [
        { role: "system", content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: String(m.content) })),
      ],
      params: {
        model: env.LEARNER_QA_MODEL,
        ...modelSettings(assistant.effort),
        system: systemPrompt,
        messages,
      },
      remaining: await remainingToday(learner.id),
    };
  } catch (error) {
    await releaseQuestion(reservation).catch(() => undefined);
    throw error;
  }
}

/** Log the status only (the error text can echo request details) and hide the rest from the learner. */
function failure(error: unknown, chapterId: string): AppError {
  if (error instanceof AppError && !(error instanceof AiError)) return error;
  logger.error({ status: upstreamErrorStatus(error), chapterId }, "chapter question failed");
  return new AppError(TRY_LATER, 502, "QA_FAILED");
}

export async function askAboutChapter(input: AskInput, deps: ChapterQaDeps = {}): Promise<ChapterQuestionAnswer> {
  const prepared = await prepareQuestion(input);
  // Once the provider has answered, the call is paid for: the question stays counted even if
  // the answer is unusable, so nobody gets free calls by making answers fail.
  let billed = false;
  let declined = false;
  const startedAt = Date.now();
  let model = env.LEARNER_QA_MODEL;
  try {
    const provider = await lessonProvider(prepared.learnerId, prepared.reservation, deps.client);
    if (!provider) throw new AppError(NOT_AVAILABLE, 503, "QA_UNAVAILABLE");
    if (provider.kind === "chat") model = provider.model;

    let answer: string;
    if (provider.kind === "anthropic") {
      const message = await provider.client.messages.create(prepared.params);
      billed = true;
      await recordTokens(prepared.reservation, { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens });
      const text = message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("")
        .trim();
      declined = message.stop_reason === "refusal";
      answer = declined ? DECLINED : text;
    } else {
      answer = await createChatCompletion({
        provider: provider.provider,
        apiKey: provider.apiKey,
        model: provider.model,
        messages: prepared.chatMessages,
        maxTokens: ANSWER_MAX_TOKENS,
        temperature: 0.3,
        fetchImpl: deps.fetchImpl,
      });
      billed = true;
    }

    if (!answer) throw new AppError(TRY_LATER, 502, "QA_FAILED");
    await recordAnswer(prepared.reservation, { question: input.question, answer, latencyMs: Date.now() - startedAt, model, declined });
    return { answer, questionId: prepared.reservation, ...(await remainingToday(prepared.learnerId)) };
  } catch (error) {
    if (!billed) await releaseQuestion(prepared.reservation).catch(() => undefined);
    throw failure(error, prepared.chapterId);
  }
}

/** Separates a streamed answer from the message of a failure that happens after the first byte. */
export const STREAM_ERROR_MARK = "\u0000";

export type StreamedQuestion = {
  /** The learner's questions left today, counting this one. */
  remaining: { remaining: number; dailyLimit: number };
  /** Id of the stored exchange, so the learner can rate this answer. */
  questionId: string;
  /** Writes the answer as it is generated. Never throws: a late failure is written as STREAM_ERROR_MARK plus a message. */
  run: (write: (chunk: string) => void) => Promise<void>;
};

/**
 * Same checks and limits as askAboutChapter, with the answer arriving in pieces. A failure before
 * the first byte throws like the single path, so the caller can still answer with a normal error.
 */
export async function streamAnswerAboutChapter(input: AskInput, deps: ChapterQaDeps = {}): Promise<StreamedQuestion> {
  const prepared = await prepareQuestion(input);
  const run = async (write: (chunk: string) => void) => {
    let wrote = false;
    let billed = false;
    let collected = "";
    let declined = false;
    const startedAt = Date.now();
    let model = env.LEARNER_QA_MODEL;
    try {
      const provider = await lessonProvider(prepared.learnerId, prepared.reservation, deps.client);
      if (!provider) throw new AppError(NOT_AVAILABLE, 503, "QA_UNAVAILABLE");
      if (provider.kind === "chat") model = provider.model;

      if (provider.kind === "anthropic") {
        const stream = provider.client.messages.stream(prepared.params);
        stream.on("text", (delta) => {
          if (!wrote && !delta.trim()) return;
          wrote = true;
          collected += delta;
          write(delta);
        });
        const message = await stream.finalMessage();
        billed = true;
        await recordTokens(prepared.reservation, { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens });
        if (message.stop_reason === "refusal" && !wrote) {
          declined = true;
          collected = DECLINED;
          write(DECLINED);
        } else if (!wrote) throw new AppError(TRY_LATER, 502, "QA_FAILED");
      } else {
        const answer = await createChatCompletion({
          provider: provider.provider,
          apiKey: provider.apiKey,
          model: provider.model,
          messages: prepared.chatMessages,
          maxTokens: ANSWER_MAX_TOKENS,
          temperature: 0.3,
          fetchImpl: deps.fetchImpl,
        });
        billed = true;
        if (!answer.trim()) throw new AppError(TRY_LATER, 502, "QA_FAILED");
        wrote = true;
        collected = answer;
        write(answer);
      }
      await recordAnswer(prepared.reservation, {
        question: input.question,
        answer: collected,
        latencyMs: Date.now() - startedAt,
        model,
        declined,
      });
    } catch (error) {
      // Text already streamed means the provider was generating, and billing, this answer.
      if (!billed && !wrote) await releaseQuestion(prepared.reservation).catch(() => undefined);
      write(STREAM_ERROR_MARK + failure(error, prepared.chapterId).message);
    }
  };
  return { remaining: prepared.remaining, questionId: prepared.reservation, run };
}
