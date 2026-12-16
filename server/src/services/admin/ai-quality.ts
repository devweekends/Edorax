import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/index.js";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import {
  AI_EVALUATION_FLAGS,
  AI_QUALITY_LIMITS,
  EVALUATOR_KINDS,
  type AiQualityOverview,
  type AiQualityRange,
  type CountByKey,
  type EvaluationSummary,
  type EvaluationView,
  type EvaluatorKind,
  type FrequentQuestion,
  type FrequentQuestionsView,
  type InteractionDetail,
  type InteractionList,
  type InteractionListItem,
  type LearningIssuesView,
} from "../../shared/api/ai-quality.js";
import { NotFoundError } from "../../utils/errors.js";
import type { AiQualityRangeQuery, FrequentQuestionsQuery, InteractionsQuery, ReviewBody } from "../../validations/ai-quality.js";
import { evaluateWithAi, toEvaluationView } from "../ai/chapter-qa/evaluator.js";
import { ADMIN_AUDIT_ACTIONS, recordAdminAction, type AdminActor } from "./audit.js";
import { pageInfo, resolvePaging } from "./paging.js";

// Read side of the AI answer quality dashboard (docs/18-ai-answer-quality.mdx). Everything here is for
// platform administrators only: the routes sit behind authenticate + requireAdmin. Aggregates run in
// SQL over LearnerQuestion, and nothing returns a name or an email: learners appear as a stable
// pseudonym. Every figure is computed from stored rows. Where a measurement was not recorded (older
// rows, removed text, no feedback) the value is null or counted separately, never filled in.

const DAY_MS = 86_400_000;

// ---- Range and helpers ---------------------------------------------------------------------------

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export type ResolvedRange = { from: Date; toExclusive: Date; range: AiQualityRange };

/** Inclusive UTC days. Defaults to the last 30 days, and never reaches back further than the maximum span. */
export function resolveRange(query: { from?: string; to?: string }, now = new Date()): ResolvedRange {
  const toDay = query.to ?? isoDay(now);
  const toExclusive = new Date(Date.parse(`${toDay}T00:00:00.000Z`) + DAY_MS);
  const earliest = toExclusive.getTime() - AI_QUALITY_LIMITS.maxRangeDays * DAY_MS;
  const wanted = query.from
    ? Date.parse(`${query.from}T00:00:00.000Z`)
    : toExclusive.getTime() - AI_QUALITY_LIMITS.defaultRangeDays * DAY_MS;
  const from = new Date(Math.max(wanted, earliest));
  return { from, toExclusive, range: { from: isoDay(from), to: toDay } };
}

/** Rows of LearnerQuestion (aliased `q`) in range, optionally for one course. */
function scope(range: ResolvedRange, courseId?: string | null): Prisma.Sql {
  return Prisma.sql`q."createdAt" >= ${range.from} AND q."createdAt" < ${range.toExclusive}${
    courseId ? Prisma.sql` AND q."courseId" = ${courseId}` : Prisma.empty
  }`;
}

function pct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

const round2 = (value: number | null | undefined) => (value == null ? null : Math.round(value * 100) / 100);

/** A stable pseudonym for a learner. It is not reversible without the user id, and it shows no name or email. */
export function learnerLabel(userId: string): string {
  return `L-${createHash("sha256").update(`learner-qa:${userId}`).digest("hex").slice(0, 8)}`;
}

function excerpt(text: string | null): string | null {
  if (text == null) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > AI_QUALITY_LIMITS.excerptChars ? `${flat.slice(0, AI_QUALITY_LIMITS.excerptChars)}…` : flat;
}

async function loadTitles(courseIds: string[], chapterIds: string[]) {
  const courses: Array<{ id: string; title: string }> = courseIds.length
    ? await prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, title: true } })
    : [];
  const chapters: Array<{ id: string; title: string }> = chapterIds.length
    ? await prisma.chapter.findMany({ where: { id: { in: chapterIds } }, select: { id: true, title: true } })
    : [];
  return {
    course: new Map(courses.map((row) => [row.id, row.title])),
    chapter: new Map(chapters.map((row) => [row.id, row.title])),
  };
}

// ---- Overview ----------------------------------------------------------------------------------------

type TotalsRow = {
  questions: number;
  responses: number;
  users: number;
  declined: number;
  followups: number;
  input_tokens: number;
  output_tokens: number;
  lat_n: number;
  lat_avg: number | null;
  lat_p50: number | null;
  lat_p95: number | null;
  fb: number;
  helpful: number;
  not_helpful: number;
  with_text: number;
  text_removed: number;
};

function emptySummary(): EvaluationSummary {
  return { evaluated: 0, avgRelevance: null, avgCompleteness: null, avgClarity: null, avgAccuracy: null, flags: [] };
}

export async function loadOverview(query: AiQualityRangeQuery, now = new Date()): Promise<AiQualityOverview> {
  const range = resolveRange(query, now);
  const courseId = query.courseId ?? null;
  const where = scope(range, courseId);

  const [totalsRows, categoryRows, reasonRows, dayRows, clockRows, chapterRows, evalRows, evalFlagRows] = await Promise.all([
    prisma.$queryRaw<TotalsRow[]>(Prisma.sql`
      SELECT COUNT(*)::int AS questions,
        COUNT(q."answerChars")::int AS responses,
        COUNT(DISTINCT q."userId")::int AS users,
        COUNT(*) FILTER (WHERE q."declined")::int AS declined,
        COUNT(*) FILTER (WHERE q."isFollowUp")::int AS followups,
        COALESCE(SUM(q."inputTokens"), 0)::float8 AS input_tokens,
        COALESCE(SUM(q."outputTokens"), 0)::float8 AS output_tokens,
        COUNT(q."latencyMs")::int AS lat_n,
        AVG(q."latencyMs")::float8 AS lat_avg,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY q."latencyMs")::float8 AS lat_p50,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY q."latencyMs")::float8 AS lat_p95,
        COUNT(q."feedbackRating")::int AS fb,
        COUNT(*) FILTER (WHERE q."feedbackRating" = 'HELPFUL')::int AS helpful,
        COUNT(*) FILTER (WHERE q."feedbackRating" = 'NOT_HELPFUL')::int AS not_helpful,
        COUNT(q."question")::int AS with_text,
        COUNT(*) FILTER (WHERE q."contentPurgedAt" IS NOT NULL)::int AS text_removed
      FROM "LearnerQuestion" q WHERE ${where}`),
    prisma.$queryRaw<Array<{ key: string | null; count: number }>>(Prisma.sql`
      SELECT q."category" AS key, COUNT(*)::int AS count FROM "LearnerQuestion" q WHERE ${where} GROUP BY q."category" ORDER BY count DESC`),
    prisma.$queryRaw<Array<{ key: string; count: number }>>(Prisma.sql`
      SELECT r.reason AS key, COUNT(*)::int AS count
      FROM "LearnerQuestion" q CROSS JOIN LATERAL unnest(q."feedbackReasons") AS r(reason)
      WHERE ${where} GROUP BY r.reason ORDER BY count DESC`),
    prisma.$queryRaw<Array<{ date: string; questions: number; helpful: number; not_helpful: number; declined: number; avg_latency: number | null }>>(Prisma.sql`
      SELECT to_char(date_trunc('day', q."createdAt"), 'YYYY-MM-DD') AS date,
        COUNT(*)::int AS questions,
        COUNT(*) FILTER (WHERE q."feedbackRating" = 'HELPFUL')::int AS helpful,
        COUNT(*) FILTER (WHERE q."feedbackRating" = 'NOT_HELPFUL')::int AS not_helpful,
        COUNT(*) FILTER (WHERE q."declined")::int AS declined,
        AVG(q."latencyMs")::float8 AS avg_latency
      FROM "LearnerQuestion" q WHERE ${where} GROUP BY 1 ORDER BY 1`),
    prisma.$queryRaw<Array<{ hour: number; dow: number; n: number }>>(Prisma.sql`
      SELECT EXTRACT(HOUR FROM q."createdAt")::int AS hour, EXTRACT(DOW FROM q."createdAt")::int AS dow, COUNT(*)::int AS n
      FROM "LearnerQuestion" q WHERE ${where} GROUP BY 1, 2`),
    prisma.$queryRaw<Array<{ courseId: string; chapterId: string; questions: number; not_helpful: number; followups: number }>>(Prisma.sql`
      SELECT q."courseId", q."chapterId", COUNT(*)::int AS questions,
        COUNT(*) FILTER (WHERE q."feedbackRating" = 'NOT_HELPFUL')::int AS not_helpful,
        COUNT(*) FILTER (WHERE q."isFollowUp")::int AS followups
      FROM "LearnerQuestion" q WHERE ${where}
      GROUP BY q."courseId", q."chapterId" ORDER BY questions DESC, q."chapterId" LIMIT 10`),
    prisma.$queryRaw<Array<{ evaluator: EvaluatorKind; n: number; rel: number | null; comp: number | null; clar: number | null; acc: number | null }>>(Prisma.sql`
      SELECT e."evaluator"::text AS evaluator, COUNT(*)::int AS n,
        AVG(e."relevance")::float8 AS rel, AVG(e."completeness")::float8 AS comp,
        AVG(e."clarity")::float8 AS clar, AVG(e."accuracy")::float8 AS acc
      FROM "AiAnswerEvaluation" e JOIN "LearnerQuestion" q ON q."id" = e."questionId"
      WHERE ${where} GROUP BY e."evaluator"`),
    prisma.$queryRaw<Array<{ evaluator: EvaluatorKind; key: string; count: number }>>(Prisma.sql`
      SELECT e."evaluator"::text AS evaluator, f.flag AS key, COUNT(*)::int AS count
      FROM "AiAnswerEvaluation" e JOIN "LearnerQuestion" q ON q."id" = e."questionId"
      CROSS JOIN LATERAL unnest(e."flags") AS f(flag)
      WHERE ${where} GROUP BY e."evaluator", f.flag ORDER BY count DESC`),
  ]);

  const t: TotalsRow = totalsRows[0] ?? {
    questions: 0, responses: 0, users: 0, declined: 0, followups: 0, input_tokens: 0, output_tokens: 0, lat_n: 0,
    lat_avg: null, lat_p50: null, lat_p95: null, fb: 0, helpful: 0, not_helpful: 0, with_text: 0, text_removed: 0,
  };

  // One row per day, including days with no questions, so the trend chart has no gaps.
  const byDay = new Map(dayRows.map((row) => [row.date, row]));
  const daily: AiQualityOverview["daily"] = [];
  for (let at = range.from.getTime(); at < range.toExclusive.getTime(); at += DAY_MS) {
    const date = isoDay(new Date(at));
    const row = byDay.get(date);
    daily.push({
      date,
      questions: row?.questions ?? 0,
      helpful: row?.helpful ?? 0,
      notHelpful: row?.not_helpful ?? 0,
      declined: row?.declined ?? 0,
      avgLatencyMs: row?.avg_latency == null ? null : Math.round(row.avg_latency),
    });
  }

  const byHour = Array<number>(24).fill(0);
  const byWeekday = Array<number>(7).fill(0);
  for (const row of clockRows) {
    byHour[row.hour] = (byHour[row.hour] ?? 0) + row.n;
    byWeekday[row.dow] = (byWeekday[row.dow] ?? 0) + row.n;
  }

  const titles = await loadTitles(
    [...new Set(chapterRows.map((row) => row.courseId))],
    [...new Set(chapterRows.map((row) => row.chapterId))]
  );

  const evaluation = Object.fromEntries(EVALUATOR_KINDS.map((kind) => [kind, emptySummary()])) as Record<EvaluatorKind, EvaluationSummary>;
  for (const row of evalRows) {
    evaluation[row.evaluator] = {
      ...evaluation[row.evaluator],
      evaluated: row.n,
      avgRelevance: round2(row.rel),
      avgCompleteness: round2(row.comp),
      avgClarity: round2(row.clar),
      // Only a human review can set accuracy; for the other kinds this stays null.
      avgAccuracy: row.evaluator === "HUMAN" ? round2(row.acc) : null,
    };
  }
  for (const row of evalFlagRows) evaluation[row.evaluator].flags.push({ key: row.key, count: row.count });

  return {
    range: range.range,
    courseId,
    retentionDays: env.LEARNER_QA_RETENTION_DAYS,
    totals: {
      questions: t.questions,
      responses: t.responses,
      activeUsers: t.users,
      avgQuestionsPerUser: t.users > 0 ? round2(t.questions / t.users) : null,
      declined: t.declined,
      followUps: t.followups,
      inputTokens: Math.round(t.input_tokens),
      outputTokens: Math.round(t.output_tokens),
    },
    latency: { measured: t.lat_n, avgMs: t.lat_avg == null ? null : Math.round(t.lat_avg), p50Ms: t.lat_p50 == null ? null : Math.round(t.lat_p50), p95Ms: t.lat_p95 == null ? null : Math.round(t.lat_p95) },
    feedback: {
      total: t.fb,
      helpful: t.helpful,
      notHelpful: t.not_helpful,
      helpfulPct: pct(t.helpful, t.fb),
      notHelpfulPct: pct(t.not_helpful, t.fb),
      responseRatePct: pct(t.fb, t.responses),
    },
    coverage: {
      withText: t.with_text,
      textRemoved: t.text_removed,
      beforeTracking: Math.max(0, t.questions - t.with_text - t.text_removed),
    },
    categories: categoryRows.map((row): CountByKey => ({ key: row.key ?? "UNCATEGORIZED", count: row.count })),
    reasons: reasonRows.map((row): CountByKey => ({ key: row.key, count: row.count })),
    daily,
    byHour,
    byWeekday,
    topChapters: chapterRows.map((row) => ({
      courseId: row.courseId,
      chapterId: row.chapterId,
      courseTitle: titles.course.get(row.courseId) ?? null,
      chapterTitle: titles.chapter.get(row.chapterId) ?? null,
      questions: row.questions,
      notHelpful: row.not_helpful,
      followUps: row.followups,
    })),
    evaluation,
  };
}

// ---- Frequent and problem questions ----------------------------------------------------------------

/**
 * Questions grouped by their normalised wording. "count" lists questions asked at least twice; "negative"
 * lists those with at least one not-helpful rating, worst first. Only identical wording groups together:
 * two differently worded versions of one question count separately.
 */
export async function loadFrequentQuestions(query: FrequentQuestionsQuery, now = new Date()): Promise<FrequentQuestionsView> {
  const range = resolveRange(query, now);
  const where = scope(range, query.courseId);
  const tail =
    query.sort === "negative"
      ? Prisma.sql`HAVING COUNT(*) FILTER (WHERE q."feedbackRating" = 'NOT_HELPFUL') > 0 ORDER BY not_helpful DESC, count DESC`
      : Prisma.sql`HAVING COUNT(*) >= 2 ORDER BY count DESC, MAX(q."createdAt") DESC`;
  const rows = await prisma.$queryRaw<
    Array<{ sample: string; category: string | null; count: number; learners: number; chapters: number; helpful: number; not_helpful: number }>
  >(Prisma.sql`
    SELECT (array_agg(q."question" ORDER BY q."createdAt" DESC))[1] AS sample,
      (array_agg(q."category" ORDER BY q."createdAt" DESC))[1] AS category,
      COUNT(*)::int AS count,
      COUNT(DISTINCT q."userId")::int AS learners,
      COUNT(DISTINCT q."chapterId")::int AS chapters,
      COUNT(*) FILTER (WHERE q."feedbackRating" = 'HELPFUL')::int AS helpful,
      COUNT(*) FILTER (WHERE q."feedbackRating" = 'NOT_HELPFUL')::int AS not_helpful
    FROM "LearnerQuestion" q
    WHERE ${where} AND q."questionHash" IS NOT NULL AND q."question" IS NOT NULL
    GROUP BY q."questionHash"
    ${tail}
    LIMIT ${query.limit}`);
  return {
    range: range.range,
    sort: query.sort,
    items: rows.map(
      (row): FrequentQuestion => ({
        sample: excerpt(row.sample) ?? "",
        category: row.category,
        count: row.count,
        learners: row.learners,
        chapters: row.chapters,
        helpful: row.helpful,
        notHelpful: row.not_helpful,
      })
    ),
  };
}

// ---- Learning experience problems -----------------------------------------------------------------

export async function loadLearningIssues(query: AiQualityRangeQuery, now = new Date()): Promise<LearningIssuesView> {
  const range = resolveRange(query, now);
  const courseId = query.courseId ?? null;
  const where = scope(range, courseId);
  const min = AI_QUALITY_LIMITS.minChapterSample;

  const repeated = Prisma.sql`
    SELECT q."userId" AS user_id, q."chapterId" AS chapter_id
    FROM "LearnerQuestion" q
    WHERE ${where} AND q."questionHash" IS NOT NULL
    GROUP BY q."userId", q."chapterId", q."questionHash" HAVING COUNT(*) >= 2`;

  const [totalsRows, repeatRows, repeatByChapter, chapterRows] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        questions: number; followups: number; simplify: number; correction: number; clarification: number;
        incorrect: number; incomplete: number; irrelevant: number;
      }>
    >(Prisma.sql`
      SELECT COUNT(*)::int AS questions,
        COUNT(*) FILTER (WHERE q."isFollowUp")::int AS followups,
        COUNT(*) FILTER (WHERE 'SIMPLIFY_REQUEST' = ANY(q."signals"))::int AS simplify,
        COUNT(*) FILTER (WHERE 'CORRECTION' = ANY(q."signals"))::int AS correction,
        COUNT(*) FILTER (WHERE 'CLARIFICATION' = ANY(q."signals"))::int AS clarification,
        COUNT(*) FILTER (WHERE 'INCORRECT' = ANY(q."feedbackReasons"))::int AS incorrect,
        COUNT(*) FILTER (WHERE 'INCOMPLETE' = ANY(q."feedbackReasons"))::int AS incomplete,
        COUNT(*) FILTER (WHERE 'IRRELEVANT' = ANY(q."feedbackReasons"))::int AS irrelevant
      FROM "LearnerQuestion" q WHERE ${where}`),
    prisma.$queryRaw<Array<{ groups: number; learners: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS groups, COUNT(DISTINCT user_id)::int AS learners FROM (${repeated}) g`),
    prisma.$queryRaw<Array<{ chapter_id: string; groups: number }>>(Prisma.sql`
      SELECT chapter_id, COUNT(*)::int AS groups FROM (${repeated}) g GROUP BY chapter_id`),
    prisma.$queryRaw<
      Array<{ courseId: string; chapterId: string; questions: number; learners: number; followups: number; fb: number; not_helpful: number; simplify: number }>
    >(Prisma.sql`
      SELECT q."courseId", q."chapterId", COUNT(*)::int AS questions, COUNT(DISTINCT q."userId")::int AS learners,
        COUNT(*) FILTER (WHERE q."isFollowUp")::int AS followups,
        COUNT(q."feedbackRating")::int AS fb,
        COUNT(*) FILTER (WHERE q."feedbackRating" = 'NOT_HELPFUL')::int AS not_helpful,
        COUNT(*) FILTER (WHERE 'SIMPLIFY_REQUEST' = ANY(q."signals"))::int AS simplify
      FROM "LearnerQuestion" q WHERE ${where}
      GROUP BY q."courseId", q."chapterId" HAVING COUNT(*) >= ${min}
      ORDER BY questions DESC, q."chapterId" LIMIT 25`),
  ]);

  const t = totalsRows[0] ?? { questions: 0, followups: 0, simplify: 0, correction: 0, clarification: 0, incorrect: 0, incomplete: 0, irrelevant: 0 };
  const repeatGroups = new Map(repeatByChapter.map((row) => [row.chapter_id, row.groups]));
  const titles = await loadTitles([...new Set(chapterRows.map((row) => row.courseId))], [...new Set(chapterRows.map((row) => row.chapterId))]);

  return {
    range: range.range,
    courseId,
    minChapterSample: min,
    totals: {
      questions: t.questions,
      followUps: t.followups,
      followUpRatePct: pct(t.followups, t.questions),
      simplifyRequests: t.simplify,
      corrections: t.correction,
      clarifications: t.clarification,
      reportedIncorrect: t.incorrect,
      reportedIncomplete: t.incomplete,
      reportedIrrelevant: t.irrelevant,
      repeatedQuestionGroups: repeatRows[0]?.groups ?? 0,
      learnersRepeating: repeatRows[0]?.learners ?? 0,
    },
    chapters: chapterRows.map((row) => ({
      courseId: row.courseId,
      chapterId: row.chapterId,
      courseTitle: titles.course.get(row.courseId) ?? null,
      chapterTitle: titles.chapter.get(row.chapterId) ?? null,
      questions: row.questions,
      learners: row.learners,
      followUpRatePct: pct(row.followups, row.questions),
      notHelpfulPct: pct(row.not_helpful, row.fb),
      feedback: row.fb,
      simplifyRequests: row.simplify,
      repeatedQuestionGroups: repeatGroups.get(row.chapterId) ?? 0,
    })),
  };
}

// ---- Inspection ------------------------------------------------------------------------------------------

/** Rule flags that suggest a structural problem. Appropriate declines and style nits do not queue a review. */
const REVIEW_QUEUE_FLAGS = ["TRUNCATED", "LOW_OVERLAP", "UNBALANCED_CODE_FENCE", "TOO_SHORT", ...AI_EVALUATION_FLAGS];

async function repeatedIds(range: ResolvedRange, courseId?: string | null): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT id FROM (
      SELECT q."id", COUNT(*) OVER (PARTITION BY q."userId", q."questionHash") AS c
      FROM "LearnerQuestion" q WHERE ${scope(range, courseId)} AND q."questionHash" IS NOT NULL
    ) t WHERE c >= 2 LIMIT 5000`);
  return rows.map((row) => row.id);
}

export async function listInteractions(query: InteractionsQuery, now = new Date()): Promise<InteractionList> {
  const range = resolveRange(query, now);
  const where: Prisma.LearnerQuestionWhereInput = {
    createdAt: { gte: range.from, lt: range.toExclusive },
    ...(query.courseId ? { courseId: query.courseId } : {}),
    ...(query.chapterId ? { chapterId: query.chapterId } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.rating === "NONE" ? { feedbackRating: null } : query.rating ? { feedbackRating: query.rating } : {}),
  };
  const and: Prisma.LearnerQuestionWhereInput[] = [];
  switch (query.flag) {
    case "FOLLOW_UP":
      and.push({ isFollowUp: true });
      break;
    case "DECLINED":
      and.push({ declined: true });
      break;
    case "SIMPLIFY_REQUEST":
      and.push({ signals: { has: "SIMPLIFY_REQUEST" } });
      break;
    case "CORRECTION":
      and.push({ signals: { has: "CORRECTION" } });
      break;
    case "REPEATED":
      and.push({ id: { in: await repeatedIds(range, query.courseId) } });
      break;
    case "NEEDS_REVIEW":
      // Not yet reviewed by a person, and the learner, the wording or a check suggests a problem.
      and.push(
        { evaluations: { none: { evaluator: "HUMAN" } } },
        {
          OR: [
            { feedbackRating: "NOT_HELPFUL" },
            { signals: { has: "CORRECTION" } },
            { evaluations: { some: { evaluator: { in: ["RULE", "AI"] }, flags: { hasSome: REVIEW_QUEUE_FLAGS } } } },
          ],
        }
      );
      break;
    default:
      break;
  }
  if (and.length) where.AND = and;

  const total = await prisma.learnerQuestion.count({ where });
  const paging = resolvePaging(query, total);
  const rows = await prisma.learnerQuestion.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: paging.skip,
    take: paging.take,
    select: {
      id: true, createdAt: true, userId: true, courseId: true, chapterId: true, question: true, category: true,
      feedbackRating: true, feedbackReasons: true, signals: true, declined: true, isFollowUp: true, latencyMs: true,
      evaluations: { select: { evaluator: true } },
    },
  });
  const titles = await loadTitles([...new Set(rows.map((row) => row.courseId))], [...new Set(rows.map((row) => row.chapterId))]);

  return {
    items: rows.map(
      (row): InteractionListItem => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        learner: learnerLabel(row.userId),
        courseId: row.courseId,
        courseTitle: titles.course.get(row.courseId) ?? null,
        chapterId: row.chapterId,
        chapterTitle: titles.chapter.get(row.chapterId) ?? null,
        questionExcerpt: excerpt(row.question),
        category: row.category,
        rating: row.feedbackRating,
        reasons: row.feedbackReasons,
        signals: row.signals,
        declined: row.declined,
        isFollowUp: row.isFollowUp,
        latencyMs: row.latencyMs,
        contentAvailable: row.question !== null,
        evaluated: {
          RULE: row.evaluations.some((e) => e.evaluator === "RULE"),
          AI: row.evaluations.some((e) => e.evaluator === "AI"),
          HUMAN: row.evaluations.some((e) => e.evaluator === "HUMAN"),
        },
      })
    ),
    page: pageInfo(paging),
  };
}

/** One exchange with its text. The controller records the view in the audit log before returning this. */
export async function loadInteraction(questionId: string): Promise<InteractionDetail> {
  const row = await prisma.learnerQuestion.findUnique({
    where: { id: questionId },
    include: { evaluations: true },
  });
  if (!row) throw new NotFoundError("Interaction not found");

  const [repeats, parent, titles] = await Promise.all([
    row.questionHash
      ? prisma.learnerQuestion.count({ where: { userId: row.userId, questionHash: row.questionHash } })
      : Promise.resolve(null),
    row.followUpOfId
      ? prisma.learnerQuestion.findFirst({ where: { id: row.followUpOfId, userId: row.userId }, select: { id: true, question: true } })
      : Promise.resolve(null),
    loadTitles([row.courseId], [row.chapterId]),
  ]);

  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    learner: learnerLabel(row.userId),
    courseId: row.courseId,
    courseTitle: titles.course.get(row.courseId) ?? null,
    chapterId: row.chapterId,
    chapterTitle: titles.chapter.get(row.chapterId) ?? null,
    category: row.category,
    rating: row.feedbackRating,
    reasons: row.feedbackReasons,
    signals: row.signals,
    declined: row.declined,
    isFollowUp: row.isFollowUp,
    latencyMs: row.latencyMs,
    evaluated: {
      RULE: row.evaluations.some((e) => e.evaluator === "RULE"),
      AI: row.evaluations.some((e) => e.evaluator === "AI"),
      HUMAN: row.evaluations.some((e) => e.evaluator === "HUMAN"),
    },
    question: row.question,
    answer: row.answer,
    feedbackComment: row.feedbackComment,
    feedbackAt: row.feedbackAt?.toISOString() ?? null,
    model: row.model,
    answerChars: row.answerChars,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    learnerRepeats: repeats,
    followUpOf: parent ? { id: parent.id, questionExcerpt: excerpt(parent.question) } : null,
    contentPurgedAt: row.contentPurgedAt?.toISOString() ?? null,
    retentionDays: env.LEARNER_QA_RETENTION_DAYS,
    evaluations: row.evaluations
      .map(toEvaluationView)
      .sort((a, b) => EVALUATOR_KINDS.indexOf(a.evaluator) - EVALUATOR_KINDS.indexOf(b.evaluator)),
  };
}

// ---- Human review ---------------------------------------------------------------------------------------

/**
 * Save an administrator's review. This is the only place `accuracy` is ever written, and the only kind of
 * evaluation that can carry it. A later review by anyone replaces the earlier one.
 */
export async function saveHumanReview(input: { questionId: string; adminId: string; body: ReviewBody }): Promise<EvaluationView> {
  const exists = await prisma.learnerQuestion.findUnique({ where: { id: input.questionId }, select: { id: true } });
  if (!exists) throw new NotFoundError("Interaction not found");
  const { body } = input;
  const data = {
    accuracy: body.accuracy ?? null,
    relevance: body.relevance ?? null,
    completeness: body.completeness ?? null,
    clarity: body.clarity ?? null,
    flags: [...new Set(body.flags)],
    rationale: (body.note ? { note: body.note } : {}) as Prisma.InputJsonValue,
    reviewerId: input.adminId,
  };
  const saved = await prisma.aiAnswerEvaluation.upsert({
    where: { questionId_evaluator: { questionId: input.questionId, evaluator: "HUMAN" } },
    create: { questionId: input.questionId, evaluator: "HUMAN", ...data },
    update: data,
  });
  return toEvaluationView(saved);
}

// ---- Audited actions ------------------------------------------------------------------------------------

/**
 * Open one exchange. Reading a learner's question and the answer is private data, so the view is written to
 * the audit log first; if that write fails the text is not returned.
 */
export async function viewInteraction(questionId: string, actor: AdminActor): Promise<InteractionDetail> {
  const detail = await loadInteraction(questionId);
  await recordAdminAction(prisma, {
    actor,
    action: ADMIN_AUDIT_ACTIONS.AI_QA_VIEW,
    targetType: "LearnerQuestion",
    targetId: questionId,
    summary: `Viewed an AI question and answer from learner ${detail.learner}`,
    metadata: { courseId: detail.courseId, chapterId: detail.chapterId },
  });
  return detail;
}

export async function evaluateInteraction(questionId: string, actor: AdminActor): Promise<EvaluationView> {
  const evaluation = await evaluateWithAi({ adminId: actor.id, questionId });
  await recordAdminAction(prisma, {
    actor,
    action: ADMIN_AUDIT_ACTIONS.AI_QA_EVALUATE,
    targetType: "LearnerQuestion",
    targetId: questionId,
    summary: "Ran an AI evaluation on an AI answer",
  });
  return evaluation;
}

export async function reviewInteraction(questionId: string, actor: AdminActor, body: ReviewBody): Promise<EvaluationView> {
  const review = await saveHumanReview({ questionId, adminId: actor.id, body });
  await recordAdminAction(prisma, {
    actor,
    action: ADMIN_AUDIT_ACTIONS.AI_QA_REVIEW,
    targetType: "LearnerQuestion",
    targetId: questionId,
    summary: "Saved a human review of an AI answer",
  });
  return review;
}
