import { describe, expect, it } from "vitest";
import {
  evaluateCadence,
  nextIntervalDays,
  selectDigestItems,
} from "../../../../src/services/review-digest/selection.js";
import {
  signReviewDigestToken,
  verifyReviewDigestToken,
} from "../../../../src/services/review-digest/tokens.js";
import type { DigestCandidate, ItemStateSnapshot } from "../../../../src/services/review-digest/types.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function candidate(over: Partial<DigestCandidate> = {}): DigestCandidate {
  return {
    itemKey: "hl:1",
    kind: "highlight",
    courseSlug: "course-a",
    courseTitle: "Course A",
    chapterId: "ch-1",
    chapterSlug: "chap-1",
    chapterTitle: "Chapter 1",
    body: "Indexes speed up reads at the cost of updating secondary B-trees on writes.",
    note: null,
    createdAt: new Date("2026-12-01T10:00:00.000Z"),
    ...over,
  };
}

describe("review-digest spaced intervals & selection", () => {
  it("expands Leitner intervals and clamps at 90 days", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 12].map(nextIntervalDays)).toEqual([
      1, 3, 7, 14, 30, 60, 90, 90, 90,
    ]);
  });

  it("skips when fewer than 3 eligible items exist unless force preview is set", () => {
    const now = new Date("2026-12-07T08:00:00.000Z");
    const items = [
      candidate({ itemKey: "hl:1" }),
      candidate({ itemKey: "hl:2", chapterId: "ch-2" }),
      candidate({ itemKey: "hl:short", body: "Too short" }),
    ];

    expect(selectDigestItems(items, new Map(), { count: 5, now })).toEqual([]);
    expect(selectDigestItems(items, new Map(), { count: 5, now, force: true })).toHaveLength(2);
  });

  it("excludes discarded items, items inside 14-day cooldown, and overly long code", () => {
    const now = new Date("2026-12-07T08:00:00.000Z");
    const recentSent = new Date(now.getTime() - 5 * DAY_MS);
    const oldSent = new Date(now.getTime() - 20 * DAY_MS);

    const items: DigestCandidate[] = [
      candidate({ itemKey: "hl:discarded" }),
      candidate({ itemKey: "hl:cooldown", chapterId: "ch-2" }),
      candidate({
        itemKey: "code:too-long",
        kind: "code",
        chapterId: "ch-3",
        body: Array.from({ length: 18 }, (_, i) => `const x${i} = ${i};`).join("\n"),
      }),
      candidate({ itemKey: "hl:ok-1", chapterId: "ch-4" }),
      candidate({ itemKey: "hl:ok-2", chapterId: "ch-5" }),
      candidate({ itemKey: "hl:ok-3", chapterId: "ch-6" }),
    ];

    const states = new Map<string, ItemStateSnapshot>([
      ["hl:discarded", { reviewCount: 1, lastSentAt: oldSent, nextDueAt: now, discardedAt: now }],
      ["hl:cooldown", { reviewCount: 1, lastSentAt: recentSent, nextDueAt: now, discardedAt: null }],
    ]);

    const picked = selectDigestItems(items, states, { count: 5, now });
    expect(picked.map((i) => i.itemKey).sort()).toEqual(["hl:ok-1", "hl:ok-2", "hl:ok-3"]);
  });

  it("prioritizes annotated highlights and learning logs, mixes recent & older, and enforces MAX_PER_CHAPTER=2", () => {
    const now = new Date("2026-12-07T08:00:00.000Z");
    const recentDate = new Date(now.getTime() - 3 * DAY_MS);
    const oldDate = new Date(now.getTime() - 25 * DAY_MS);

    const items: DigestCandidate[] = [
      candidate({ itemKey: "bare-1", kind: "highlight", chapterId: "ch-1", createdAt: recentDate }),
      candidate({ itemKey: "bare-2", kind: "highlight", chapterId: "ch-1", createdAt: recentDate }),
      candidate({
        itemKey: "annotated-1",
        kind: "highlight",
        chapterId: "ch-1",
        note: "Remember this rule when designing compound keys.",
        createdAt: recentDate,
      }),
      candidate({
        itemKey: "log-1",
        kind: "learning_log",
        chapterId: "ch-1",
        courseSlug: "course-a",
        createdAt: recentDate,
      }),
      candidate({
        itemKey: "old-open",
        kind: "open_question",
        chapterId: "ch-2",
        courseSlug: "course-b",
        createdAt: oldDate,
      }),
      candidate({
        itemKey: "old-note",
        kind: "heading_note",
        chapterId: "ch-3",
        courseSlug: "course-c",
        createdAt: oldDate,
      }),
      candidate({
        itemKey: "old-hl",
        kind: "highlight",
        chapterId: "ch-4",
        courseSlug: "course-b",
        createdAt: oldDate,
      }),
    ];

    const picked = selectDigestItems(items, new Map(), { count: 5, now });
    const keys = picked.map((p) => p.itemKey);

    expect(picked).toHaveLength(5);
    expect(keys).toContain("annotated-1");
    expect(keys).toContain("log-1");
    expect(keys.some((k) => k === "old-open" || k === "old-note")).toBe(true);
    const ch1Count = picked.filter((p) => p.chapterId === "ch-1").length;
    expect(ch1Count).toBeLessThanOrEqual(2);
  });
});

describe("review-digest cadence rules", () => {
  // Sunday 2026-12-06 08:15 UTC = 13:15 Asia/Karachi
  const sundayMorningUtc = new Date("2026-12-06T08:15:00.000Z");
  // Monday 2026-12-07 08:15 UTC
  const mondayMorningUtc = new Date("2026-12-07T08:15:00.000Z");

  it("enforces OFF, paused, same-day idempotency, hour match, and weekday schedule", () => {
    expect(
      evaluateCadence({
        now: sundayMorningUtc,
        timeZone: "UTC",
        frequency: "OFF",
        sendHourLocal: 8,
        lastSentLocalDay: null,
        pausedAt: null,
        lastActiveAt: sundayMorningUtc,
        reminderSentToday: false,
      }),
    ).toEqual({ send: false, reason: "off" });

    expect(
      evaluateCadence({
        now: sundayMorningUtc,
        timeZone: "UTC",
        frequency: "WEEKLY",
        sendHourLocal: 8,
        lastSentLocalDay: "2026-12-06",
        pausedAt: null,
        lastActiveAt: sundayMorningUtc,
        reminderSentToday: false,
      }),
    ).toMatchObject({ send: false, reason: "already-sent-today" });

    expect(
      evaluateCadence({
        now: mondayMorningUtc,
        timeZone: "UTC",
        frequency: "WEEKLY",
        sendHourLocal: 8,
        lastSentLocalDay: null,
        pausedAt: null,
        lastActiveAt: mondayMorningUtc,
        reminderSentToday: false,
      }),
    ).toMatchObject({ send: false, reason: "not-scheduled-day" });

    expect(
      evaluateCadence({
        now: mondayMorningUtc,
        timeZone: "UTC",
        frequency: "THREE_PER_WEEK",
        sendHourLocal: 8,
        lastSentLocalDay: null,
        pausedAt: null,
        lastActiveAt: mondayMorningUtc,
        reminderSentToday: false,
      }),
    ).toEqual({ send: true, localDay: "2026-12-07", effectiveFrequency: "THREE_PER_WEEK" });

    // Local timezone hour shift: 08:15 UTC is 13:15 in Asia/Karachi (+5).
    expect(
      evaluateCadence({
        now: mondayMorningUtc,
        timeZone: "Asia/Karachi",
        frequency: "DAILY",
        sendHourLocal: 13,
        lastSentLocalDay: null,
        pausedAt: null,
        lastActiveAt: mondayMorningUtc,
        reminderSentToday: false,
      }),
    ).toEqual({ send: true, localDay: "2026-12-07", effectiveFrequency: "DAILY" });
  });

  it("blocks stacking with same-day reminders and steps down / pauses on inactivity", () => {
    expect(
      evaluateCadence({
        now: sundayMorningUtc,
        timeZone: "UTC",
        frequency: "DAILY",
        sendHourLocal: 8,
        lastSentLocalDay: null,
        pausedAt: null,
        lastActiveAt: sundayMorningUtc,
        reminderSentToday: true,
      }),
    ).toMatchObject({ send: false, reason: "reminder-stacked" });

    // 35 days inactive -> DAILY steps down to WEEKLY (does not send on Monday, sends on Sunday as WEEKLY).
    const thirtyFiveDaysAgo = new Date(mondayMorningUtc.getTime() - 35 * DAY_MS);
    expect(
      evaluateCadence({
        now: mondayMorningUtc,
        timeZone: "UTC",
        frequency: "DAILY",
        sendHourLocal: 8,
        lastSentLocalDay: null,
        pausedAt: null,
        lastActiveAt: thirtyFiveDaysAgo,
        reminderSentToday: false,
      }),
    ).toMatchObject({ send: false, reason: "not-scheduled-day" });

    expect(
      evaluateCadence({
        now: sundayMorningUtc,
        timeZone: "UTC",
        frequency: "DAILY",
        sendHourLocal: 8,
        lastSentLocalDay: null,
        pausedAt: null,
        lastActiveAt: new Date(sundayMorningUtc.getTime() - 35 * DAY_MS),
        reminderSentToday: false,
      }),
    ).toEqual({ send: true, localDay: "2026-12-06", effectiveFrequency: "WEEKLY" });

    // 65 days inactive -> auto-pauses.
    expect(
      evaluateCadence({
        now: sundayMorningUtc,
        timeZone: "UTC",
        frequency: "WEEKLY",
        sendHourLocal: 8,
        lastSentLocalDay: null,
        pausedAt: null,
        lastActiveAt: new Date(sundayMorningUtc.getTime() - 65 * DAY_MS),
        reminderSentToday: false,
      }),
    ).toEqual({ send: false, reason: "auto-pause-inactive" });
  });
});

describe("review-digest action tokens", () => {
  it("verifies signed tokens and rejects tampering or expiration", () => {
    const now = 1_800_000_000_000;
    const token = signReviewDigestToken({ uid: "user_1", act: "discard", key: "hl:123" }, now, 60_000);

    expect(verifyReviewDigestToken(token, now + 10_000)).toEqual({
      uid: "user_1",
      act: "discard",
      key: "hl:123",
      exp: now + 60_000,
    });
    expect(verifyReviewDigestToken(token, now + 120_000)).toBeNull();
    expect(verifyReviewDigestToken(`${token}tamper`, now + 10_000)).toBeNull();
  });
});
