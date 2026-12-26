import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "../../src/generated/prisma/index.js";
import { prisma } from "../../src/db/prisma.js";
import { questionHash } from "../../src/services/ai/chapter-qa/analysis.js";
import { recordAnswer, saveAnswerFeedback } from "../../src/services/ai/chapter-qa/answer-log.js";
import { reserveQuestion } from "../../src/services/ai/chapter-qa/usage.js";
import {
  learnerLabel,
  listInteractions,
  loadFrequentQuestions,
  loadLearningIssues,
  loadOverview,
  reviewInteraction,
  viewInteraction,
} from "../../src/services/admin/ai-quality.js";
import { runLearnerQaRetention } from "../../src/services/jobs/learner-qa-retention.js";

// Real-database tests for AI answer quality (docs/18-ai-answer-quality.mdx). Every aggregate is scoped to a
// course id made for this run, so other tests' rows cannot change the expected numbers.

const tag = `aiq-${Date.now()}`;
const COURSE = `course-${tag}`;
const CHAPTER = `chapter-${tag}`;
const NOW = new Date("2026-12-15T12:00:00.000Z");
const RANGE = { from: "2026-12-01", to: "2026-12-15" };
const at = (iso: string) => new Date(`${iso}Z`);

describe("AI answer quality", () => {
  let userA = "";
  let userB = "";
  let adminId = "";
  const created: string[] = [];

  async function row(data: Partial<Prisma.LearnerQuestionUncheckedCreateInput> & { userId: string; createdAt: Date }, course = COURSE) {
    const made = await prisma.learnerQuestion.create({ data: { courseId: course, chapterId: CHAPTER, ...data } });
    created.push(made.id);
    return made;
  }

  beforeAll(async () => {
    userA = (await prisma.user.create({ data: { email: `a-${tag}@test.local`, name: "Alice Private", role: "MENTEE" } })).id;
    userB = (await prisma.user.create({ data: { email: `b-${tag}@test.local`, name: "Bob Private", role: "MENTEE" } })).id;
    adminId = (await prisma.user.create({ data: { email: `admin-${tag}@test.local`, name: "Admin", role: "ADMIN" } })).id;
  });

  afterAll(async () => {
    await prisma.adminAuditLog.deleteMany({ where: { actorId: adminId } });
    await prisma.learnerQuestion.deleteMany({ where: { courseId: { startsWith: `course-${tag}` } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB, adminId] } } });
  });

  describe("tracking a question and its answer", () => {
    it("stores the question with its labels in the same step as the usage row, and the answer afterwards", async () => {
      const course = `course-${tag}-track`;
      const id = await reserveQuestion({
        userId: userA,
        courseId: course,
        chapterId: CHAPTER,
        details: {
          question: "What is a closure?",
          category: "CONCEPT",
          signals: [],
          questionHash: questionHash("What is a closure?"),
          isFollowUp: false,
          followUpOfId: null,
        },
      });
      created.push(id);
      await recordAnswer(id, {
        question: "What is a closure?",
        answer: "A closure is a function that keeps access to the variables around it. It is how counters stay private.",
        latencyMs: 1234,
        model: "test-model",
        declined: false,
      });
      const stored = await prisma.learnerQuestion.findUniqueOrThrow({ where: { id }, include: { evaluations: true } });
      expect(stored).toMatchObject({ question: "What is a closure?", category: "CONCEPT", latencyMs: 1234, model: "test-model", declined: false });
      expect(stored.answerChars).toBe(stored.answer!.length);
      const rule = stored.evaluations.find((evaluation) => evaluation.evaluator === "RULE");
      expect(rule).toBeDefined();
      expect(rule!.accuracy).toBeNull();
    });

    it("still creates a plain usage row when no details are given (practice quizzes)", async () => {
      const id = await reserveQuestion({ userId: userA, courseId: `course-${tag}-plain`, chapterId: CHAPTER });
      created.push(id);
      const stored = await prisma.learnerQuestion.findUniqueOrThrow({ where: { id } });
      expect(stored.question).toBeNull();
      expect(stored.signals).toEqual([]);
    });

    it("never throws when the answer cannot be saved", async () => {
      await expect(recordAnswer("does-not-exist", { question: "q?", answer: "a", latencyMs: 1, model: "m", declined: false })).resolves.toBeUndefined();
    });
  });

  describe("learner feedback", () => {
    it("lets the learner rate their own answer, change it, and clears reasons on a helpful rating", async () => {
      const own = await row({ userId: userA, createdAt: at("2026-12-10T09:00:00"), question: "Why?" });
      await saveAnswerFeedback({
        userId: userA,
        chapterId: CHAPTER,
        questionId: own.id,
        feedback: { rating: "NOT_HELPFUL", reasons: ["INCORRECT", "INCORRECT", "UNCLEAR"], comment: "  It skipped a step  " },
      });
      let stored = await prisma.learnerQuestion.findUniqueOrThrow({ where: { id: own.id } });
      expect(stored).toMatchObject({ feedbackRating: "NOT_HELPFUL", feedbackComment: "It skipped a step" });
      expect([...stored.feedbackReasons].sort()).toEqual(["INCORRECT", "UNCLEAR"]);
      expect(stored.feedbackAt).not.toBeNull();

      await saveAnswerFeedback({ userId: userA, chapterId: CHAPTER, questionId: own.id, feedback: { rating: "HELPFUL" } });
      stored = await prisma.learnerQuestion.findUniqueOrThrow({ where: { id: own.id } });
      expect(stored).toMatchObject({ feedbackRating: "HELPFUL", feedbackReasons: [], feedbackComment: null });
    });

    it("refuses feedback on another learner's answer or through another chapter", async () => {
      const own = await row({ userId: userA, createdAt: at("2026-12-10T10:00:00"), question: "Mine?" });
      await expect(
        saveAnswerFeedback({ userId: userB, chapterId: CHAPTER, questionId: own.id, feedback: { rating: "HELPFUL" } })
      ).rejects.toMatchObject({ statusCode: 404 });
      await expect(
        saveAnswerFeedback({ userId: userA, chapterId: "other-chapter", questionId: own.id, feedback: { rating: "HELPFUL" } })
      ).rejects.toMatchObject({ statusCode: 404 });
      const stored = await prisma.learnerQuestion.findUniqueOrThrow({ where: { id: own.id } });
      expect(stored.feedbackRating).toBeNull();
    });

    it("does not keep a comment written after the text was removed", async () => {
      const old = await row({ userId: userA, createdAt: at("2026-12-10T11:00:00"), contentPurgedAt: new Date() });
      await saveAnswerFeedback({ userId: userA, chapterId: CHAPTER, questionId: old.id, feedback: { rating: "NOT_HELPFUL", comment: "late note" } });
      const stored = await prisma.learnerQuestion.findUniqueOrThrow({ where: { id: old.id } });
      expect(stored.feedbackRating).toBe("NOT_HELPFUL");
      expect(stored.feedbackComment).toBeNull();
    });
  });

  describe("evaluation separation", () => {
    it("lets only a human review carry an accuracy score", async () => {
      const target = await row({ userId: userA, createdAt: at("2026-12-10T12:00:00"), question: "q", answer: "a" });
      const base = { questionId: target.id, relevance: 4, completeness: 4, clarity: 4 };
      await expect(prisma.aiAnswerEvaluation.create({ data: { ...base, evaluator: "AI", accuracy: 5 } })).rejects.toThrow();
      await expect(prisma.aiAnswerEvaluation.create({ data: { ...base, evaluator: "RULE", accuracy: 5 } })).rejects.toThrow();
      await expect(prisma.aiAnswerEvaluation.create({ data: { ...base, evaluator: "HUMAN", accuracy: 5 } })).resolves.toMatchObject({ accuracy: 5 });
    });

    it("rejects scores outside 1 to 5", async () => {
      const target = await row({ userId: userA, createdAt: at("2026-12-10T12:30:00"), question: "q", answer: "a" });
      await expect(prisma.aiAnswerEvaluation.create({ data: { questionId: target.id, evaluator: "AI", relevance: 6 } })).rejects.toThrow();
      await expect(prisma.aiAnswerEvaluation.create({ data: { questionId: target.id, evaluator: "AI", clarity: 0 } })).rejects.toThrow();
    });

    it("keeps one evaluation per kind and replaces a repeated human review", async () => {
      const target = await row({ userId: userA, createdAt: at("2026-12-10T13:00:00"), question: "q", answer: "a" });
      const actor = { id: adminId, email: `admin-${tag}@test.local` };
      await reviewInteraction(target.id, actor, { accuracy: 2, flags: ["INCORRECT"], note: "Wrong formula" });
      const second = await reviewInteraction(target.id, actor, { accuracy: 4, flags: [], note: "Fixed on re-read" });
      expect(second).toMatchObject({ evaluator: "HUMAN", accuracy: 4, rationale: { note: "Fixed on re-read" } });
      expect(await prisma.aiAnswerEvaluation.count({ where: { questionId: target.id, evaluator: "HUMAN" } })).toBe(1);
      const audit = await prisma.adminAuditLog.findFirst({ where: { actorId: adminId, action: "ai-qa.review", targetId: target.id } });
      expect(audit).not.toBeNull();
    });
  });

  describe("analytics", () => {
    const course = `course-${tag}-stats`;
    const ids: Record<string, string> = {};

    beforeAll(async () => {
      const r1 = await row(
        { userId: userA, createdAt: at("2026-12-10T09:00:00"), question: "What is a closure?", answer: "A closure keeps variables.", answerChars: 26, category: "CONCEPT", latencyMs: 1000, feedbackRating: "HELPFUL", questionHash: questionHash("What is a closure?"), inputTokens: 100, outputTokens: 50 },
        course
      );
      const r2 = await row(
        { userId: userA, createdAt: at("2026-12-10T21:00:00"), question: "Why does my loop fail?", answer: "Check the loop bound.", answerChars: 21, category: "TROUBLESHOOTING", latencyMs: 3000, feedbackRating: "NOT_HELPFUL", feedbackReasons: ["INCORRECT", "INCOMPLETE"], isFollowUp: true, signals: ["CLARIFICATION"], questionHash: questionHash("Why does my loop fail?"), inputTokens: 200, outputTokens: 80 },
        course
      );
      const r3 = await row(
        { userId: userB, createdAt: at("2026-12-12T09:00:00"), question: "Tell me about cats", answer: "I can only help with this chapter.", answerChars: 34, category: "GENERAL", latencyMs: 2000, declined: true, questionHash: questionHash("Tell me about cats") },
        course
      );
      const r4 = await row({ userId: userB, createdAt: at("2026-12-12T10:00:00") }, course); // from before tracking
      const r5 = await row(
        { userId: userB, createdAt: at("2026-12-05T08:00:00"), answerChars: 10, category: "GENERAL", feedbackRating: "NOT_HELPFUL", feedbackReasons: ["IRRELEVANT"], contentPurgedAt: new Date("2026-12-14T00:00:00Z") },
        course
      );
      await row({ userId: userA, createdAt: at("2026-11-20T09:00:00"), question: "Out of range?", category: "GENERAL" }, course);
      Object.assign(ids, { r1: r1.id, r2: r2.id, r3: r3.id, r4: r4.id, r5: r5.id });

      await prisma.aiAnswerEvaluation.createMany({
        data: [
          { questionId: r1.id, evaluator: "RULE", relevance: 4, completeness: 4, clarity: 4, flags: [] },
          { questionId: r2.id, evaluator: "RULE", relevance: 2, completeness: 2, clarity: 4, flags: ["LOW_OVERLAP", "TOO_SHORT"] },
          { questionId: r1.id, evaluator: "AI", relevance: 5, completeness: 4, clarity: 5, groundedness: "SUPPORTED", flags: [] },
          { questionId: r2.id, evaluator: "HUMAN", accuracy: 2, flags: ["INCORRECT"] },
        ],
      });
    });

    it("totals questions, responses, users, feedback and latency from stored rows only", async () => {
      const overview = await loadOverview({ ...RANGE, courseId: course }, NOW);
      expect(overview.totals).toMatchObject({
        questions: 5,
        responses: 4,
        activeUsers: 2,
        avgQuestionsPerUser: 2.5,
        declined: 1,
        followUps: 1,
        inputTokens: 300,
        outputTokens: 130,
      });
      expect(overview.latency).toEqual({ measured: 3, avgMs: 2000, p50Ms: 2000, p95Ms: 2900 });
      expect(overview.feedback).toEqual({ total: 3, helpful: 1, notHelpful: 2, helpfulPct: 33.3, notHelpfulPct: 66.7, responseRatePct: 75 });
      expect(overview.coverage).toEqual({ withText: 3, textRemoved: 1, beforeTracking: 1 });
    });

    it("groups categories and reasons, labelling older rows as not categorized", async () => {
      const overview = await loadOverview({ ...RANGE, courseId: course }, NOW);
      const categories = Object.fromEntries(overview.categories.map((entry) => [entry.key, entry.count]));
      expect(categories).toEqual({ CONCEPT: 1, TROUBLESHOOTING: 1, GENERAL: 2, UNCATEGORIZED: 1 });
      const reasons = Object.fromEntries(overview.reasons.map((entry) => [entry.key, entry.count]));
      expect(reasons).toEqual({ INCORRECT: 1, INCOMPLETE: 1, IRRELEVANT: 1 });
    });

    it("returns one point per day, including days without questions, and the hour pattern", async () => {
      const overview = await loadOverview({ ...RANGE, courseId: course }, NOW);
      expect(overview.daily).toHaveLength(15);
      expect(overview.daily[0]!.date).toBe("2026-12-01");
      expect(overview.daily.at(-1)!.date).toBe("2026-12-15");
      const byDate = Object.fromEntries(overview.daily.map((day) => [day.date, day]));
      expect(byDate["2026-12-10"]).toMatchObject({ questions: 2, helpful: 1, notHelpful: 1, avgLatencyMs: 2000 });
      expect(byDate["2026-12-11"]).toMatchObject({ questions: 0, helpful: 0, notHelpful: 0, avgLatencyMs: null });
      expect(overview.byHour[9]).toBe(2);
      expect(overview.byHour[21]).toBe(1);
      expect(overview.byHour.reduce((sum, count) => sum + count, 0)).toBe(5);
    });

    it("keeps heuristic, AI and human evaluations apart and never reports accuracy for the first two", async () => {
      const { evaluation } = await loadOverview({ ...RANGE, courseId: course }, NOW);
      expect(evaluation.RULE).toMatchObject({ evaluated: 2, avgRelevance: 3, avgCompleteness: 3, avgClarity: 4, avgAccuracy: null });
      expect(evaluation.RULE.flags.map((flag) => flag.key).sort()).toEqual(["LOW_OVERLAP", "TOO_SHORT"]);
      expect(evaluation.AI).toMatchObject({ evaluated: 1, avgRelevance: 5, avgAccuracy: null });
      expect(evaluation.HUMAN).toMatchObject({ evaluated: 1, avgAccuracy: 2 });
    });

    it("shows empty values, not invented ones, for a range with no questions", async () => {
      const overview = await loadOverview({ from: "2026-01-01", to: "2026-01-10", courseId: course }, NOW);
      expect(overview.totals).toMatchObject({ questions: 0, responses: 0, activeUsers: 0, avgQuestionsPerUser: null });
      expect(overview.latency).toEqual({ measured: 0, avgMs: null, p50Ms: null, p95Ms: null });
      expect(overview.feedback).toMatchObject({ total: 0, helpfulPct: null, notHelpfulPct: null, responseRatePct: null });
      expect(overview.categories).toEqual([]);
      expect(overview.daily).toHaveLength(10);
    });

    it("filters by date range", async () => {
      const narrow = await loadOverview({ from: "2026-12-12", to: "2026-12-12", courseId: course }, NOW);
      expect(narrow.totals.questions).toBe(2);
      const withEarlier = await loadOverview({ from: "2026-11-01", to: "2026-12-15", courseId: course }, NOW);
      expect(withEarlier.totals.questions).toBe(6);
    });

    it("lists interactions without answers and with pseudonymous learners", async () => {
      const list = await listInteractions({ ...RANGE, courseId: course }, NOW);
      expect(list.page.total).toBe(5);
      const json = JSON.stringify(list);
      expect(json).not.toContain("Alice Private");
      expect(json).not.toContain(`a-${tag}@test.local`);
      expect(json).not.toContain("A closure keeps variables.");
      const first = list.items.find((item) => item.id === ids.r1)!;
      expect(first.learner).toBe(learnerLabel(userA));
      expect(first.learner).toMatch(/^L-[0-9a-f]{8}$/);
      expect(first.questionExcerpt).toBe("What is a closure?");
      expect(first.evaluated).toEqual({ RULE: true, AI: true, HUMAN: false });
      const purged = list.items.find((item) => item.id === ids.r5)!;
      expect(purged).toMatchObject({ questionExcerpt: null, contentAvailable: false });
    });

    it("filters the inspection list by rating, category, flag and review queue", async () => {
      const where = { ...RANGE, courseId: course };
      expect((await listInteractions({ ...where, rating: "NOT_HELPFUL" }, NOW)).items.map((i) => i.id).sort()).toEqual([ids.r2, ids.r5].sort());
      expect((await listInteractions({ ...where, rating: "NONE" }, NOW)).page.total).toBe(2);
      expect((await listInteractions({ ...where, category: "GENERAL" }, NOW)).page.total).toBe(2);
      expect((await listInteractions({ ...where, flag: "DECLINED" }, NOW)).items.map((i) => i.id)).toEqual([ids.r3]);
      expect((await listInteractions({ ...where, flag: "FOLLOW_UP" }, NOW)).items.map((i) => i.id)).toEqual([ids.r2]);
      // r2 and r5 were rated not helpful; r2 already has a human review, so only r5 still needs one.
      expect((await listInteractions({ ...where, flag: "NEEDS_REVIEW" }, NOW)).items.map((i) => i.id)).toEqual([ids.r5]);
    });

    it("pages the list and clamps a page past the end", async () => {
      const page = await listInteractions({ ...RANGE, courseId: course, pageSize: 2, page: 99 }, NOW);
      expect(page.page).toMatchObject({ page: 3, pageSize: 2, total: 5, pageCount: 3 });
      expect(page.items).toHaveLength(1);
    });

    it("writes an audit entry before returning the text of one exchange", async () => {
      const actor = { id: adminId, email: `admin-${tag}@test.local` };
      const detail = await viewInteraction(ids.r1!, actor);
      expect(detail).toMatchObject({ question: "What is a closure?", answer: "A closure keeps variables.", learner: learnerLabel(userA) });
      expect(detail.evaluations.map((e) => e.evaluator)).toEqual(["RULE", "AI"]);
      expect(detail.evaluations.find((e) => e.evaluator === "AI")).toMatchObject({ accuracy: null, groundedness: "SUPPORTED" });
      const audit = await prisma.adminAuditLog.findFirst({ where: { actorId: adminId, action: "ai-qa.view", targetId: ids.r1 } });
      expect(audit).not.toBeNull();
      expect(audit!.summary).not.toContain("Alice");
      expect(JSON.stringify(detail)).not.toContain(`a-${tag}@test.local`);
    });

    it("does not return text, or write an audit entry, for an unknown exchange", async () => {
      const before = await prisma.adminAuditLog.count({ where: { actorId: adminId, action: "ai-qa.view" } });
      await expect(viewInteraction("missing", { id: adminId, email: "x@test.local" })).rejects.toMatchObject({ statusCode: 404 });
      expect(await prisma.adminAuditLog.count({ where: { actorId: adminId, action: "ai-qa.view" } })).toBe(before);
    });
  });

  describe("frequent and problem questions", () => {
    const course = `course-${tag}-freq`;

    beforeAll(async () => {
      const same = (userId: string, hour: string, rating?: "HELPFUL" | "NOT_HELPFUL", question = "How do I reverse a list?") =>
        row({ userId, createdAt: at(`2026-12-10T${hour}:00`), question, questionHash: questionHash(question), category: "CODING", ...(rating ? { feedbackRating: rating } : {}) }, course);
      await same(userA, "08:00", "NOT_HELPFUL");
      await same(userA, "09:00");
      await same(userB, "10:00", "NOT_HELPFUL", "how do i reverse a list??");
      await same(userB, "11:00", "HELPFUL", "A question asked once");
      await row({ userId: userB, createdAt: at("2026-12-10T12:00:00"), question: "Purged one" }, course).then((made) =>
        prisma.learnerQuestion.update({ where: { id: made.id }, data: { question: null, questionHash: null, contentPurgedAt: new Date() } })
      );
    });

    it("groups the same question across wording and punctuation, and lists only questions asked more than once", async () => {
      const view = await loadFrequentQuestions({ ...RANGE, courseId: course, sort: "count", limit: 20 }, NOW);
      expect(view.items).toHaveLength(1);
      expect(view.items[0]).toMatchObject({ count: 3, learners: 2, chapters: 1, helpful: 0, notHelpful: 2, category: "CODING" });
    });

    it("ranks questions with not-helpful feedback, and skips rows whose text was removed", async () => {
      const view = await loadFrequentQuestions({ ...RANGE, courseId: course, sort: "negative", limit: 5 }, NOW);
      expect(view.items).toHaveLength(1);
      expect(view.items[0]!.notHelpful).toBe(2);
      expect(view.items.some((item) => item.sample === "")).toBe(false);
    });

    it("finds repeated questions and chapters with enough questions to rank", async () => {
      const issues = await loadLearningIssues({ ...RANGE, courseId: course }, NOW);
      expect(issues.totals.questions).toBe(5);
      // userA asked the same question twice in the chapter; userB's reworded one has the same normalised text but once.
      expect(issues.totals.repeatedQuestionGroups).toBe(1);
      expect(issues.totals.learnersRepeating).toBe(1);
      expect(issues.chapters).toHaveLength(1);
      expect(issues.chapters[0]).toMatchObject({ chapterId: CHAPTER, questions: 5, learners: 2, repeatedQuestionGroups: 1, feedback: 3 });
      expect(issues.chapters[0]!.notHelpfulPct).toBe(66.7);
    });

    it("does not rank a chapter with fewer questions than the minimum sample", async () => {
      const issues = await loadLearningIssues({ ...RANGE, courseId: `course-${tag}-track` }, NOW);
      expect(issues.chapters).toEqual([]);
    });
  });

  describe("retention", () => {
    it("removes text past the window, keeps counts and ratings, and does not touch newer or text-free rows", async () => {
      const course = `course-${tag}-ret`;
      const old = new Date(NOW.getTime());
      old.setUTCFullYear(2020);
      const stale = await row(
        { userId: userA, createdAt: old, question: "Old question", answer: "Old answer", questionHash: "abc", feedbackRating: "NOT_HELPFUL", feedbackComment: "old comment", category: "CODING", latencyMs: 900 },
        course
      );
      await prisma.aiAnswerEvaluation.create({ data: { questionId: stale.id, evaluator: "AI", relevance: 3, rationale: { relevance: "quotes the old answer" } } });
      const noText = await row({ userId: userA, createdAt: old }, course);
      const recent = await row({ userId: userA, createdAt: new Date(), question: "Fresh question", answer: "Fresh answer" }, course);

      const result = await runLearnerQaRetention(new Date());
      expect(result.purged).toBeGreaterThanOrEqual(1);

      const purged = await prisma.learnerQuestion.findUniqueOrThrow({ where: { id: stale.id }, include: { evaluations: true } });
      expect(purged).toMatchObject({ question: null, answer: null, questionHash: null, feedbackComment: null, feedbackRating: "NOT_HELPFUL", category: "CODING", latencyMs: 900 });
      expect(purged.contentPurgedAt).not.toBeNull();
      expect(purged.evaluations[0]).toMatchObject({ relevance: 3, rationale: {} });

      expect((await prisma.learnerQuestion.findUniqueOrThrow({ where: { id: noText.id } })).contentPurgedAt).toBeNull();
      expect(await prisma.learnerQuestion.findUniqueOrThrow({ where: { id: recent.id } })).toMatchObject({ question: "Fresh question", answer: "Fresh answer", contentPurgedAt: null });

      expect((await runLearnerQaRetention(new Date())).purged).toBe(0);
    });
  });

  it("removes a learner's exchanges and their evaluations when the account is deleted", async () => {
    const leaver = (await prisma.user.create({ data: { email: `leaver-${tag}@test.local`, name: "Leaver", role: "MENTEE" } })).id;
    const made = await prisma.learnerQuestion.create({ data: { userId: leaver, courseId: `course-${tag}-del`, chapterId: CHAPTER, question: "q", answer: "a" } });
    await prisma.aiAnswerEvaluation.create({ data: { questionId: made.id, evaluator: "RULE", relevance: 3 } });
    await prisma.user.delete({ where: { id: leaver } });
    expect(await prisma.learnerQuestion.count({ where: { id: made.id } })).toBe(0);
    expect(await prisma.aiAnswerEvaluation.count({ where: { questionId: made.id } })).toBe(0);
  });
});
