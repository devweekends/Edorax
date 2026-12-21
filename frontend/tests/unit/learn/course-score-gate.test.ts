import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CourseScoreGatePanel } from "@/components/learn/course-score-gate";
import type { ScoreGate } from "@/shared/api/course-scores";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock("@/server/actions/course-score", () => ({
  saveChapterScoreAction: vi.fn(),
  saveCourseScoreAction: vi.fn(),
  snoozeChapterScoreAction: vi.fn(),
}));

const pair = (canSnooze: boolean): ScoreGate => ({
  kind: "CHAPTERS",
  chaptersCompleted: 4,
  continueFrom: { slug: "chapter-d", title: "Chapter D" },
  chapterId: "chapter-d-id",
  titles: ["Chapter C", "Chapter D"],
  quiz: false,
  canSnooze,
});

const render = (gate: ScoreGate) =>
  renderToStaticMarkup(createElement(CourseScoreGatePanel, { courseSlug: "aws", chapterTitle: "Chapter E", gate }));

describe("the quick score card", () => {
  it("offers Not now, and says when the next card comes", () => {
    const html = render(pair(true));
    expect(html).toContain("Not now");
    expect(html).toContain("We will ask again after the next two chapters.");
  });

  it("drops Not now once the learner has skipped as often as is allowed, and says why", () => {
    const html = render(pair(false));
    expect(html).not.toContain("Not now");
    expect(html).toContain("You have skipped the last two, so please give a quick score this time.");
  });

  it("never offers Not now on the first course score", () => {
    const html = render({ kind: "COURSE", chaptersCompleted: 2, continueFrom: null });
    expect(html).not.toContain("Not now");
  });
});
