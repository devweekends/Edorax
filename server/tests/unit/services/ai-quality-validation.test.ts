import { describe, expect, it, vi } from "vitest";

vi.mock("../../../src/db/prisma.js", () => ({ prisma: {} }));

const { answerFeedbackBody, askChapterBody } = await import("../../../src/validations/chapters.js");
const { aiQualityRangeQuery, frequentQuestionsQuery, interactionsQuery, reviewBody } = await import("../../../src/validations/ai-quality.js");
const { learnerLabel, resolveRange } = await import("../../../src/services/admin/ai-quality.js");

describe("learner feedback body", () => {
  it("accepts a bare rating, so feedback never has to carry more", () => {
    expect(answerFeedbackBody.safeParse({ rating: "HELPFUL" }).success).toBe(true);
    expect(answerFeedbackBody.safeParse({ rating: "NOT_HELPFUL" }).success).toBe(true);
  });

  it("accepts reasons and a comment with a not helpful rating", () => {
    const parsed = answerFeedbackBody.safeParse({ rating: "NOT_HELPFUL", reasons: ["INCORRECT", "INCOMPLETE"], comment: "  Skipped a step " });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.comment).toBe("Skipped a step");
  });

  it("rejects reasons on a helpful rating, unknown reasons, odd ratings and long comments", () => {
    expect(answerFeedbackBody.safeParse({ rating: "HELPFUL", reasons: ["INCORRECT"] }).success).toBe(false);
    expect(answerFeedbackBody.safeParse({ rating: "NOT_HELPFUL", reasons: ["RUDE"] }).success).toBe(false);
    expect(answerFeedbackBody.safeParse({ rating: "MEH" }).success).toBe(false);
    expect(answerFeedbackBody.safeParse({}).success).toBe(false);
    expect(answerFeedbackBody.safeParse({ rating: "NOT_HELPFUL", comment: "x".repeat(501) }).success).toBe(false);
  });

  it("lets a question name the earlier exchange it follows up", () => {
    expect(askChapterBody.safeParse({ question: "and then?", previous: { question: "why?", answer: "Because." }, previousId: "abc123" }).success).toBe(true);
    expect(askChapterBody.safeParse({ question: "and then?" }).success).toBe(true);
  });
});

describe("admin date range", () => {
  it("accepts no dates, one date or both", () => {
    expect(aiQualityRangeQuery.safeParse({}).success).toBe(true);
    expect(aiQualityRangeQuery.safeParse({ from: "2026-12-01" }).success).toBe(true);
    expect(aiQualityRangeQuery.safeParse({ from: "2026-12-01", to: "2026-12-15", courseId: "c1" }).success).toBe(true);
  });

  it("rejects bad formats, impossible dates, a reversed range and one that is too long", () => {
    expect(aiQualityRangeQuery.safeParse({ from: "12/01/2026" }).success).toBe(false);
    expect(aiQualityRangeQuery.safeParse({ from: "2026-02-30" }).success).toBe(false);
    expect(aiQualityRangeQuery.safeParse({ from: "2026-12-15", to: "2026-12-01" }).success).toBe(false);
    expect(aiQualityRangeQuery.safeParse({ from: "2024-01-01", to: "2026-12-01" }).success).toBe(false);
    expect(aiQualityRangeQuery.safeParse({ from: "2026-01-01", to: "2026-12-31" }).success).toBe(true);
  });

  it("resolves to the last 30 days ending today by default, counting both end days", () => {
    const { range, from, toExclusive } = resolveRange({}, new Date("2026-12-15T18:30:00.000Z"));
    expect(range).toEqual({ from: "2026-11-16", to: "2026-12-15" });
    expect(from.toISOString()).toBe("2026-11-16T00:00:00.000Z");
    expect(toExclusive.toISOString()).toBe("2026-12-16T00:00:00.000Z");
  });

  it("keeps an explicit range and counts the whole of the last day", () => {
    const { range, toExclusive } = resolveRange({ from: "2026-12-01", to: "2026-12-01" });
    expect(range).toEqual({ from: "2026-12-01", to: "2026-12-01" });
    expect(toExclusive.toISOString()).toBe("2026-12-02T00:00:00.000Z");
  });

  it("never reaches back further than the maximum when only the end date is given far from the start", () => {
    const { range } = resolveRange({ from: "2020-01-01", to: "2026-12-15" });
    expect(range.to).toBe("2026-12-15");
    expect(range.from).toBe("2025-12-15");
  });
});

describe("admin list and review inputs", () => {
  it("defaults the frequent-question sort and limit and bounds the limit", () => {
    expect(frequentQuestionsQuery.parse({})).toMatchObject({ sort: "count", limit: 20 });
    expect(frequentQuestionsQuery.parse({ sort: "negative", limit: "5" })).toMatchObject({ sort: "negative", limit: 5 });
    expect(frequentQuestionsQuery.safeParse({ limit: "0" }).success).toBe(false);
    expect(frequentQuestionsQuery.safeParse({ limit: "51" }).success).toBe(false);
    expect(frequentQuestionsQuery.safeParse({ sort: "random" }).success).toBe(false);
  });

  it("checks interaction filters and paging", () => {
    expect(interactionsQuery.safeParse({ rating: "NONE", flag: "NEEDS_REVIEW", category: "CODING", page: "2", pageSize: "50" }).success).toBe(true);
    expect(interactionsQuery.safeParse({ rating: "BAD" }).success).toBe(false);
    expect(interactionsQuery.safeParse({ flag: "ALL" }).success).toBe(false);
    expect(interactionsQuery.safeParse({ category: "MATH" }).success).toBe(false);
    expect(interactionsQuery.safeParse({ pageSize: "101" }).success).toBe(false);
    expect(interactionsQuery.safeParse({ page: "0" }).success).toBe(false);
  });

  it("needs something in a human review, and keeps scores to whole numbers 1 to 5", () => {
    expect(reviewBody.safeParse({}).success).toBe(false);
    expect(reviewBody.safeParse({ flags: [] }).success).toBe(false);
    expect(reviewBody.safeParse({ accuracy: 3 }).success).toBe(true);
    expect(reviewBody.safeParse({ flags: ["INCORRECT"] }).success).toBe(true);
    expect(reviewBody.safeParse({ note: "Formula is wrong" }).success).toBe(true);
    expect(reviewBody.safeParse({ accuracy: 6 }).success).toBe(false);
    expect(reviewBody.safeParse({ accuracy: 0 }).success).toBe(false);
    expect(reviewBody.safeParse({ accuracy: 2.5 }).success).toBe(false);
    expect(reviewBody.safeParse({ accuracy: 3, flags: ["RUDE"] }).success).toBe(false);
    expect(reviewBody.safeParse({ note: "x".repeat(1001) }).success).toBe(false);
  });
});

describe("learner pseudonym", () => {
  it("is stable, readable and carries nothing from the id", () => {
    const label = learnerLabel("user-12345");
    expect(label).toBe(learnerLabel("user-12345"));
    expect(label).toMatch(/^L-[0-9a-f]{8}$/);
    expect(label).not.toContain("12345");
    expect(learnerLabel("user-12346")).not.toBe(label);
  });
});
