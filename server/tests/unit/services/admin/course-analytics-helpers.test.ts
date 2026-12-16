import { describe, expect, it } from "vitest";
import {
  bucketKeyFor,
  bucketKeys,
  percent,
  resolveWindow,
  topTerms,
} from "../../../../src/services/admin/course-analytics-helpers.js";

const NOW = new Date("2026-12-09T15:30:00.000Z");

describe("resolveWindow", () => {
  it("covers the last N UTC days, today included", () => {
    const window = resolveWindow({ range: "7" }, NOW);
    expect(window.from).toBe("2026-12-03");
    expect(window.to).toBe("2026-12-09");
    expect(window.days).toBe(7);
    expect(window.bucket).toBe("day");
  });

  it("defaults to 30 days and groups a year into weeks", () => {
    expect(resolveWindow({}, NOW).days).toBe(30);
    const year = resolveWindow({ range: "365" }, NOW);
    expect(year.days).toBe(365);
    expect(year.bucket).toBe("week");
  });

  it("lets a custom from/to pair win over the range", () => {
    const window = resolveWindow({ range: "7", from: "2026-11-01", to: "2026-11-10" }, NOW);
    expect(window.days).toBe(10);
    expect(window.endExclusive.toISOString()).toBe("2026-11-11T00:00:00.000Z");
  });

  it("rejects half a pair, reversed dates, impossible dates and windows over a year", () => {
    expect(() => resolveWindow({ from: "2026-11-01" }, NOW)).toThrow();
    expect(() => resolveWindow({ from: "2026-11-10", to: "2026-11-01" }, NOW)).toThrow();
    expect(() => resolveWindow({ from: "2026-02-31", to: "2026-03-01" }, NOW)).toThrow();
    expect(() => resolveWindow({ from: "2025-01-01", to: "2026-12-09" }, NOW)).toThrow();
  });
});

describe("buckets", () => {
  it("lists one key per day, including quiet days", () => {
    const window = resolveWindow({ range: "7" }, NOW);
    expect(bucketKeys(window)).toHaveLength(7);
    expect(bucketKeyFor(new Date("2026-12-05T23:59:00.000Z"), window)).toBe("2026-12-05");
  });

  it("groups long windows into 7-day blocks that start at the window start", () => {
    const window = resolveWindow({ from: "2026-01-01", to: "2026-06-30" }, NOW);
    const keys = bucketKeys(window);
    expect(keys[0]).toBe("2026-01-01");
    expect(keys[1]).toBe("2026-01-08");
    expect(bucketKeyFor(new Date("2026-01-10T10:00:00.000Z"), window)).toBe("2026-01-08");
    expect(keys).toContain(bucketKeyFor(new Date("2026-06-30T00:00:00.000Z"), window));
  });
});

describe("percent", () => {
  it("rounds to one decimal and returns null for an empty whole", () => {
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(0, 5)).toBe(0);
    expect(percent(0, 0)).toBeNull();
  });
});

describe("topTerms", () => {
  it("counts a word once per review, skips stop words and needs two reviews", () => {
    const terms = topTerms([
      "Great projects, the projects were practical",
      "Practical and clear. Great pacing",
      "Clear explanations about everything",
    ]);
    expect(terms).toEqual([
      { term: "clear", count: 2 },
      { term: "great", count: 2 },
      { term: "practical", count: 2 },
    ]);
  });

  it("returns nothing when no word repeats", () => {
    expect(topTerms(["Excellent material"])).toEqual([]);
  });
});
