import { describe, expect, it } from "vitest";
import type { GuidedCheckpointInfo } from "@/lib/read-aloud/types";
import {
  extractCompletedQaTurns,
  formatRelativeChatTime,
  parseSavedChats,
  removeTimelineItem,
  savedChatToTimeline,
  seedTimelineFromHistory,
  upsertSavedChat,
  upsertSingletonCard,
  upsertStreamingQa,
  upsertTeachBackCard,
  type SavedTutorChat,
  type TutorTimelineItem,
} from "@/lib/tutor-timeline";

const sampleCheckpoint: GuidedCheckpointInfo = {
  id: "ckpt-1",
  kind: "ai",
  heading: "Idempotency keys",
  excerpt: "Clients send an idempotency key so retries do not duplicate charges.",
  sentenceIndex: 4,
  suggestedAction: "voice",
  resolvedAction: "voice",
  displayMode: "sidepanel",
};

describe("tutor chronological timeline helpers", () => {
  it("seeds newest-first QA history in oldest-first chronological order", () => {
    const items = seedTimelineFromHistory([
      { question: "Second question", answer: "Second answer" },
      { question: "First question", answer: "First answer" },
    ]);
    expect(items.map((i) => (i.kind === "qa" ? i.question : ""))).toEqual([
      "First question",
      "Second question",
    ]);
    expect(items.every((i) => i.kind === "qa" && i.status === "done")).toBe(true);
  });

  it("upserts streaming QA turns in place without duplicating turns", () => {
    let items: TutorTimelineItem[] = [];
    items = upsertStreamingQa(items, "qa-1", {
      question: "Why retries?",
      answer: "To recover",
      style: "direct",
      status: "streaming",
    });
    items = upsertStreamingQa(items, "qa-1", {
      question: "Why retries?",
      answer: "To recover from transient failures.",
      style: "direct",
      status: "done",
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "qa-1",
      kind: "qa",
      answer: "To recover from transient failures.",
      status: "done",
    });
  });

  it("moves singleton Quiz and Diagram cards to the latest timeline spot and deduplicates Teach-Back", () => {
    let items: TutorTimelineItem[] = [
      { id: "quiz-1", kind: "quiz", focus: "Old quiz", count: 3 },
      { id: "qa-1", kind: "qa", question: "Q", answer: "A", style: "socratic", status: "done" },
    ];
    items = upsertSingletonCard(items, { id: "quiz-2", kind: "quiz", focus: "New quiz", count: 1 });
    expect(items.map((i) => i.id)).toEqual(["qa-1", "quiz-2"]);

    items = upsertTeachBackCard(items, sampleCheckpoint);
    items = upsertSingletonCard(items, { id: "diag-1", kind: "diagram", focus: "Flow" });
    items = upsertTeachBackCard(items, sampleCheckpoint);
    expect(items.map((i) => i.id)).toEqual(["qa-1", "quiz-2", "diag-1", "tb-ckpt-1"]);

    items = removeTimelineItem(items, "diag-1");
    expect(items.map((i) => i.id)).toEqual(["qa-1", "quiz-2", "tb-ckpt-1"]);
  });

  it("extracts completed QA turns, persists/restores chat threads newest-first, and parses safely", () => {
    const timeline: TutorTimelineItem[] = [
      { id: "qa-1", kind: "qa", question: "First?", answer: "First answer.", style: "direct", status: "done" },
      { id: "quiz-1", kind: "quiz", focus: "Skip me", count: 1 },
      { id: "qa-2", kind: "qa", question: "Streaming?", answer: "Partial", style: "socratic", status: "streaming" },
      { id: "qa-3", kind: "qa", question: "Blank?", answer: "   ", style: "direct", status: "done" },
      { id: "qa-4", kind: "qa", question: "Second?", answer: "Second answer.", style: "socratic", status: "done" },
    ];

    const turns = extractCompletedQaTurns(timeline);
    expect(turns).toEqual([
      { id: "qa-1", question: "First?", answer: "First answer.", style: "direct" },
      { id: "qa-4", question: "Second?", answer: "Second answer.", style: "socratic" },
    ]);

    const chat1: SavedTutorChat = { id: "c1", title: "First?", updatedAt: 1000, turns };
    const chat2: SavedTutorChat = {
      id: "c2",
      title: "Newer?",
      updatedAt: 2000,
      turns: [{ id: "qa-9", question: "Newer?", answer: "Ans", style: "direct" }],
    };

    let saved = upsertSavedChat([], chat1, 2);
    saved = upsertSavedChat(saved, chat2, 2);
    expect(saved.map((c) => c.id)).toEqual(["c2", "c1"]);

    // Updating existing chat moves it to the front and avoids duplicates.
    saved = upsertSavedChat(saved, { ...chat1, updatedAt: 3000 }, 2);
    expect(saved.map((c) => c.id)).toEqual(["c1", "c2"]);

    expect(savedChatToTimeline(chat2)).toEqual([
      { id: "qa-9", kind: "qa", question: "Newer?", answer: "Ans", style: "direct", status: "done" },
    ]);

    expect(parseSavedChats(JSON.stringify(saved))).toHaveLength(2);
    expect(parseSavedChats("not-json")).toEqual([]);
    expect(parseSavedChats(JSON.stringify([{ id: "bad", turns: [] }]))).toEqual([]);

    expect(formatRelativeChatTime(10_000, 30_000)).toBe("Just now");
    expect(formatRelativeChatTime(10_000, 10_000 + 5 * 60_000)).toBe("5m ago");
    expect(formatRelativeChatTime(10_000, 10_000 + 3 * 3_600_000)).toBe("3h ago");
    expect(formatRelativeChatTime(10_000, 10_000 + 2 * 86_400_000)).toBe("2d ago");
  });
});
