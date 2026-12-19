import { describe, expect, it } from "vitest";
import {
  ABOUT_META_DESCRIPTION,
  AUTHORITATIVE_REFERENCES,
  CONTENT_MODIFIED_ISO,
  HOME_FAQS,
  buildAboutJsonLd,
  buildAiFaqJson,
  buildAiServiceJson,
  buildAiSummaryJson,
  buildHomeJsonLd,
  buildLlmsTxt,
  buildRssFeedXml,
  discoveryCacheControl,
} from "@/lib/geo";
import { META_DESCRIPTION_MAX, META_DESCRIPTION_MIN } from "@/lib/seo";
import type { CatalogCourseSummary } from "@/shared/api/catalog";

const sampleCourses: CatalogCourseSummary[] = [
  {
    id: "c-1",
    slug: "system-design",
    title: "System Design & Scaling",
    description: "Learn caching, sharding & replication by building live simulations.",
    coverUrl: null,
    difficulty: "Medium",
    estimatedHours: 24,
    category: "TECH",
    subcategory: "Architecture",
    tags: ["distributed-systems"],
    moduleCount: 6,
    chapterCount: 40,
    pricingType: "PAID",
    priceCents: 1000,
    currency: "usd",
    familySlug: "system-design",
    availableVariantSlugs: [],
    instructorName: "Edorax",
    coverAttribution: null,
    ratingAverage: 4.8,
    ratingCount: 12,
    projectGoal: "Design scalable web services",
    access: "none",
    enrolled: false,
    enrollmentStatus: null,
    progressPercent: 0,
  },
];

describe("geo metadata & discovery helpers", () => {
  it("keeps About page meta description within the 120-160 character SEO window", () => {
    expect(ABOUT_META_DESCRIPTION.length).toBeGreaterThanOrEqual(META_DESCRIPTION_MIN);
    expect(ABOUT_META_DESCRIPTION.length).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
  });

  it("emits complete JSON-LD entities on / and /about", () => {
    const home = buildHomeJsonLd();
    const types = home["@graph"].flatMap((node) => (Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]]));
    expect(types).toEqual(
      expect.arrayContaining([
        "WebSite",
        "WebPage",
        "Organization",
        "EducationalOrganization",
        "SoftwareApplication",
        "FAQPage",
        "VideoObject",
        "AudioObject",
      ]),
    );

    const webPage = home["@graph"].find((node) => node["@type"] === "WebPage") as Record<string, unknown>;
    expect(webPage.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(webPage.dateModified).toBe(CONTENT_MODIFIED_ISO);
    expect(webPage.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(webPage.citation).toEqual(AUTHORITATIVE_REFERENCES.map((ref) => ref.url));

    const fallbackHome = buildHomeJsonLd("not-a-date");
    const fallbackWebPage = fallbackHome["@graph"].find((node) => node["@type"] === "WebPage") as Record<string, unknown>;
    expect(fallbackWebPage.dateModified).toBe(CONTENT_MODIFIED_ISO);

    const org = home["@graph"].find(
      (node) => Array.isArray(node["@type"]) && node["@type"].includes("Organization"),
    ) as Record<string, unknown>;
    expect(org.sameAs).toContain("https://github.com/devweekends/Edorax");
    expect(org.contactPoint).toMatchObject({ "@type": "ContactPoint", email: "support@edorax.com" });

    const about = buildAboutJsonLd();
    const aboutPage = about["@graph"].find((n) => n["@type"] === "AboutPage") as Record<string, unknown>;
    expect(aboutPage).toBeDefined();
    expect(aboutPage.dateModified).toBe(CONTENT_MODIFIED_ISO);
    expect(aboutPage.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(aboutPage.citation).toEqual(AUTHORITATIVE_REFERENCES.map((ref) => ref.url));
  });

  it("avoids hardcoded stale December 2026 strings and provides https:// authoritative citations", () => {
    for (const [, answer] of HOME_FAQS) {
      expect(answer).not.toContain("December 2026");
    }
    expect(AUTHORITATIVE_REFERENCES.length).toBeGreaterThanOrEqual(4);
    for (const ref of AUTHORITATIVE_REFERENCES) {
      const parsed = new URL(ref.url);
      expect(parsed.protocol).toBe("https:");
      expect(ref.url).not.toMatch(/[\s()]/);
    }
  });

  it("renders /llms.txt and /ai/*.json payloads with live courses and FAQs", () => {
    const txt = buildLlmsTxt(sampleCourses);
    expect(txt).toContain("# Edorax");
    expect(txt).toContain("/about");
    expect(txt).toContain("System Design & Scaling");
    expect(txt).toContain("https://www.edorax.com/catalog/system-design");
    for (const [q] of HOME_FAQS) expect(txt).toContain(q);

    const summary = buildAiSummaryJson(sampleCourses);
    expect(summary.courseCount).toBe(1);
    expect(summary.contactEmail).toBe("support@edorax.com");

    const faq = buildAiFaqJson();
    expect(faq.items).toHaveLength(HOME_FAQS.length);

    const service = buildAiServiceJson();
    expect(service.capabilities.length).toBeGreaterThan(0);
  });

  it("generates valid escaped RSS 2.0 XML", () => {
    const xml = buildRssFeedXml(sampleCourses);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain("<rss version=\"2.0\"");
    expect(xml).toContain("<lastBuildDate>");
    expect(xml).not.toContain("<pubDate>");
    expect(xml).toContain("<title>System Design &amp; Scaling</title>");
    expect(xml).toContain("<link>https://www.edorax.com/catalog/system-design</link>");
  });

  it("neutralizes Markdown link injection, strips XML control characters, and URL-encodes slugs", () => {
    const hostileCourse: CatalogCourseSummary = {
      ...sampleCourses[0],
      id: "c-hostile",
      slug: "intro/evil?x=1#frag",
      title: "Intro](https://evil.example)\n[Phish\u0000\u000B",
      description: "See [click](https://evil.example) end\u0000\u001F",
    };
    const longCourse: CatalogCourseSummary = {
      ...sampleCourses[0],
      id: "c-long",
      slug: "long-course",
      title: "Long Course",
      description: `${"A".repeat(250)} UNREACHABLE_SUFFIX`,
    };

    const txt = buildLlmsTxt([hostileCourse, longCourse]);
    expect(txt).not.toMatch(/[^\\]\]\(https:\/\/evil\.example\)/);
    expect(txt).not.toContain("\u0000");
    expect(txt).toContain("- [Intro\\](https://evil.example) \\[Phish](https://www.edorax.com/catalog/intro%2Fevil%3Fx%3D1%23frag)");
    expect(txt).toContain(": See \\[click\\](https://evil.example) end");
    expect(txt).toContain(`: ${"A".repeat(239)}…`);
    expect(txt).not.toContain("UNREACHABLE_SUFFIX");

    const xml = buildRssFeedXml([hostileCourse]);
    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/);
    expect(xml).toContain("<link>https://www.edorax.com/catalog/intro%2Fevil%3Fx%3D1%23frag</link>");

    const summary = buildAiSummaryJson([hostileCourse]);
    expect(summary.featuredCourses[0]?.url).toBe("https://www.edorax.com/catalog/intro%2Fevil%3Fx%3D1%23frag");
  });

  it("disables shared caching for degraded fallback responses", () => {
    expect(discoveryCacheControl(false)).toBe("public, max-age=300, s-maxage=900");
    expect(discoveryCacheControl(true)).toBe("no-store");
  });
});
