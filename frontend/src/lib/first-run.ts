import type { CatalogCourseSummary } from "@/shared/api/catalog";
import type { FirstRunAnswers, FirstRunGoal, FirstRunLevel } from "@/shared/api/learner";
import type { CourseCategory } from "@/shared/domain/enums";
import { difficultyRank } from "@/lib/learner-onboarding";

// The first-run walkthrough: three taps (why you are here, which area, where you are now),
// one quick question from that area, then a plan. Everything here is a tap on a card.

export const GOAL_OPTIONS: ReadonlyArray<{ value: FirstRunGoal; label: string; hint: string }> = [
  { value: "JOB", label: "Get better at my job", hint: "Skills I can use this week" },
  { value: "CAREER", label: "Change my career", hint: "Build skills for a new role" },
  { value: "CURIOUS", label: "Learn something new", hint: "Just for me" },
  { value: "ASSIGNED", label: "My team or mentor sent me", hint: "I was asked to join" },
];

export const LEVEL_OPTIONS: ReadonlyArray<{ value: FirstRunLevel; label: string; hint: string }> = [
  { value: "NEW", label: "I am completely new", hint: "Start from the very first step" },
  { value: "SOME", label: "I have tried a little", hint: "I know a few basics" },
  { value: "WORK", label: "I already use it at work", hint: "Skip what I know" },
];

export const PACE_OPTIONS: ReadonlyArray<{ minutes: 5 | 10 | 20; label: string }> = [
  { minutes: 5, label: "5 min a day" },
  { minutes: 10, label: "10 min a day" },
  { minutes: 20, label: "20 min a day" },
];

export type TasteQuestion = {
  question: string;
  options: ReadonlyArray<{ id: string; label: string }>;
  correct: string;
  reveal: string;
};

/** One short question per area, so the learner learns something before they see a dashboard. */
export const TASTE_QUESTIONS: Record<CourseCategory, TasteQuestion> = {
  TECH: {
    question: "What does HTML do on a web page?",
    options: [
      { id: "structure", label: "Gives the page its structure: headings, text, buttons" },
      { id: "colors", label: "Picks the colors and fonts" },
      { id: "passwords", label: "Stores the users' passwords" },
    ],
    correct: "structure",
    reveal: "HTML is the structure of the page. CSS adds the colors and fonts, and the server keeps the data. You will build all three step by step.",
  },
  CLOUD_DEVOPS: {
    question: "An app works on your laptop but breaks on the server. What packs the app with everything it needs, so it runs the same everywhere?",
    options: [
      { id: "container", label: "A container" },
      { id: "spreadsheet", label: "A spreadsheet" },
      { id: "extension", label: "A browser extension" },
    ],
    correct: "container",
    reveal: "A container holds the app and everything it needs to run. The same container runs on your laptop and on the server, so there are no surprises.",
  },
  SOFT_SKILLS: {
    question: "A teammate misses a deadline that blocks your work. What is the best first step?",
    options: [
      { id: "ask", label: "Ask what happened and what they need" },
      { id: "escalate", label: "Tell the manager right away" },
      { id: "silent", label: "Say nothing and wait" },
    ],
    correct: "ask",
    reveal: "Asking first gets you the facts and keeps trust. Often the blocker is something you can help with. Going to the manager comes later, if it keeps happening.",
  },
};

/** Areas that have at least one course to start, in catalog order. */
export function availableDomains(courses: readonly CatalogCourseSummary[], order: readonly CourseCategory[]): CourseCategory[] {
  return order.filter((category) => courses.some((course) => course.category === category));
}

function levelFit(difficulty: string | null, level: FirstRunLevel): number {
  const rank = difficultyRank(difficulty);
  if (level === "NEW") return rank;
  if (level === "SOME") return Math.abs(rank - 0.5);
  return 2 - rank;
}

/**
 * The course to start with and up to two others. Free courses come first (they open lesson 1
 * with one tap), then the best fit for the learner's level, then rating.
 */
export function recommendCourses(
  courses: readonly CatalogCourseSummary[],
  answers: Pick<FirstRunAnswers, "domain" | "level">
): { main: CatalogCourseSummary | null; others: CatalogCourseSummary[]; inDomain: boolean } {
  // One card per title: a course published in several copies shows once.
  const unique = courses.filter((course, index) => courses.findIndex((other) => other.title === course.title) === index);
  const inArea = unique.filter((course) => course.category === answers.domain);
  const pool = inArea.length ? inArea : unique;
  const sorted = [...pool].sort((a, b) => {
    const free = Number(a.pricingType !== "FREE") - Number(b.pricingType !== "FREE");
    if (free) return free;
    const fit = levelFit(a.difficulty, answers.level) - levelFit(b.difficulty, answers.level);
    if (fit) return fit;
    const rating = (b.ratingAverage ?? 0) - (a.ratingAverage ?? 0);
    if (rating) return rating;
    const reviews = b.ratingCount - a.ratingCount;
    if (reviews) return reviews;
    // A fuller course is a better first step than a one-lesson demo.
    const size = b.chapterCount - a.chapterCount;
    if (size) return size;
    return a.title.localeCompare(b.title);
  });
  return { main: sorted[0] ?? null, others: sorted.slice(1, 3), inDomain: inArea.length > 0 };
}

/** Where the start button goes: free courses enroll and open lesson 1; paid ones show the course. */
export function startHref(course: CatalogCourseSummary): string {
  return course.pricingType === "FREE" ? `/enroll/${course.slug}` : `/catalog/${course.slug}`;
}
