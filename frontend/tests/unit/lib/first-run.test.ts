import { describe, expect, it } from "vitest";
import type { CatalogCourseSummary } from "@/shared/api/catalog";
import { availableDomains, recommendCourses, startHref } from "@/lib/first-run";

function course(overrides: Partial<CatalogCourseSummary>): CatalogCourseSummary {
  return {
    id: overrides.slug ?? "c",
    slug: "course",
    title: "Course",
    description: null,
    coverUrl: null,
    difficulty: "Beginner",
    estimatedHours: 4,
    category: "TECH",
    subcategory: null,
    tags: [],
    pricingType: "FREE",
    priceCents: 0,
    currency: "USD",
    projectGoal: null,
    instructorName: null,
    moduleCount: 2,
    chapterCount: 6,
    ratingAverage: null,
    ratingCount: 0,
    enrollmentLifecycle: null,
    ...overrides,
  };
}

const catalog = [
  course({ slug: "html", title: "HTML", difficulty: "Beginner", chapterCount: 27 }),
  course({ slug: "demo", title: "A one-lesson demo", difficulty: "Beginner", chapterCount: 1 }),
  course({ slug: "html-copy", title: "HTML", difficulty: "Beginner", chapterCount: 27 }),
  course({ slug: "design", title: "System design", difficulty: "Advanced" }),
  course({ slug: "paid", title: "Paid basics", difficulty: "Beginner", pricingType: "PAID", priceCents: 1000 }),
  course({ slug: "talk", title: "Hard talks", category: "SOFT_SKILLS" }),
];

describe("first-run suggestions", () => {
  it("lists only areas that have a course", () => {
    expect(availableDomains(catalog, ["TECH", "SOFT_SKILLS", "CLOUD_DEVOPS"])).toEqual(["TECH", "SOFT_SKILLS"]);
  });

  it("starts a new learner on a free beginner course, preferring a full course over a demo", () => {
    const { main, others, inDomain } = recommendCourses(catalog, { domain: "TECH", level: "NEW" });
    expect(inDomain).toBe(true);
    expect(main?.slug).toBe("html");
    expect(others.map((item) => item.slug)).toEqual(["demo", "design"]);
  });

  it("shows a course published twice under one title only once", () => {
    const { main, others } = recommendCourses(catalog, { domain: "TECH", level: "NEW" });
    expect([main, ...others].filter((item) => item?.title === "HTML")).toHaveLength(1);
  });

  it("puts advanced courses first for someone who uses it at work", () => {
    expect(recommendCourses(catalog, { domain: "TECH", level: "WORK" }).main?.slug).toBe("design");
  });

  it("falls back to the whole catalog when the area has no course yet", () => {
    const result = recommendCourses(catalog, { domain: "CLOUD_DEVOPS", level: "NEW" });
    expect(result.inDomain).toBe(false);
    expect(result.main?.slug).toBe("html");
  });

  it("opens lesson 1 for free courses and the course page for paid ones", () => {
    expect(startHref(catalog[0]!)).toBe("/enroll/html");
    expect(startHref(catalog[4]!)).toBe("/catalog/paid");
  });
});
