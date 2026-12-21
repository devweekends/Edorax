import type { CatalogCourseSummary } from "@/shared/api/catalog";
import { FEATURE_PAGES, featurePath } from "@/components/marketing/edorax/feature-pages";
import { LEARN_AREAS } from "@/lib/learn-areas";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

export const CONTACT_EMAIL = "support@edorax.com";
export const BRAND_SAME_AS = ["https://github.com/devweekends/Edorax"] as const;
export const SITE_PUBLISHED_ISO = "2025-01-01";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Current UTC date (YYYY-MM-DD) for live catalog discovery feeds. */
export function currentIsoDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** Build/deploy UTC date (YYYY-MM-DD) for static page, FAQ, and service metadata. */
export const CONTENT_MODIFIED_ISO: string =
  process.env.NEXT_PUBLIC_CONTENT_UPDATED_ISO && ISO_DATE_RE.test(process.env.NEXT_PUBLIC_CONTENT_UPDATED_ISO)
    ? process.env.NEXT_PUBLIC_CONTENT_UPDATED_ISO
    : currentIsoDate();

function safeIsoDate(value: string): string {
  return ISO_DATE_RE.test(value) ? value : CONTENT_MODIFIED_ISO;
}

export type AuthoritativeReference = {
  id: string;
  category: "Learning science" | "Official documentation";
  title: string;
  source: string;
  summary: string;
  url: string;
};

/** Peer-reviewed pedagogy research and primary technical documentation cited on / and /about. */
export const AUTHORITATIVE_REFERENCES: readonly AuthoritativeReference[] = [
  {
    id: "roediger-karpicke-2006",
    category: "Learning science",
    title: "Test-Enhanced Learning: Taking Memory Tests Improves Long-Term Retention",
    source: "Roediger & Karpicke (2006), Psychological Science",
    summary: "Demonstrates why attempting retrieval with a question first produces stronger long-term recall than passive re-reading.",
    url: "https://doi.org/10.1111/j.1467-9280.2006.01693.x",
  },
  {
    id: "freeman-2014",
    category: "Learning science",
    title: "Active learning increases student performance in science, engineering, and mathematics",
    source: "Freeman et al. (2014), PNAS",
    summary: "Meta-analysis of 225 studies showing active problem-solving improves engineering exam scores and cuts failure rates vs. lecturing.",
    url: "https://doi.org/10.1073/pnas.1319030111",
  },
  {
    id: "docker-docs",
    category: "Official documentation",
    title: "Docker Documentation & Engine Isolation",
    source: "docs.docker.com",
    summary: "Container runtime reference behind Edorax desktop shell labs where learners run commands inside clean isolated containers.",
    url: "https://docs.docker.com/",
  },
  {
    id: "kubernetes-docs",
    category: "Official documentation",
    title: "Kubernetes Official Documentation",
    source: "kubernetes.io",
    summary: "Upstream cluster concepts, workload specs, and troubleshooting standards referenced across Edorax Kubernetes labs.",
    url: "https://kubernetes.io/docs/home/",
  },
  {
    id: "postgresql-docs",
    category: "Official documentation",
    title: "PostgreSQL Manual",
    source: "postgresql.org",
    summary: "Primary reference for SQL semantics, isolation levels, locks, and indexing patterns covered in database challenges.",
    url: "https://www.postgresql.org/docs/",
  },
  {
    id: "owasp",
    category: "Official documentation",
    title: "OWASP Application Security Standards",
    source: "owasp.org",
    summary: "Open security guidance informing safe coding, API hardening, and input validation checks across engineering tracks.",
    url: "https://owasp.org/",
  },
] as const;

export const ABOUT_META_DESCRIPTION =
  "Edorax is an interactive learning platform with browser sandboxes, real Linux workspaces, narrated lessons, mentor feedback, and verified certificates.";

export const AUDIO_SAMPLE_TRANSCRIPT =
  "When you enter a web address like edorax.com, your device first checks DNS to turn the hostname into a numeric IP address before opening a TCP connection and sending a request.";

export const HOME_FAQS: ReadonlyArray<readonly [question: string, answer: string]> = [
  [
    "What is Edorax?",
    "Edorax is an interactive learning platform for software engineering, cloud, DevOps, and career skills. Every lesson starts with a question and combines hands-on browser simulations, real Linux workspaces, chapter audio, mentor reviews, and verifiable certificates.",
  ],
  [
    "Do I need to install anything?",
    "No. Lessons, quizzes, interactive system diagrams, and chapter audio all run in your browser. Only the local Linux desktop challenges use the free desktop app so you can run real commands on an isolated machine.",
  ],
  [
    "What does a program cost?",
    "Most individual programs are 10 USD each, and foundational tracks are free. There is no recurring subscription: you pay once per program, with live pricing always shown in the catalog.",
  ],
  [
    "Can I learn on my phone?",
    "Yes. Chapters, quizzes, flashcards, and compressed audio narrations are built for phones and slower connections, with offline-ready audio playback.",
  ],
  [
    "How are completions and certificates verified?",
    "Finish every chapter and pass the required quizzes and capstone checks to unlock a completion certificate. Every certificate has a public verification URL, QR code, LinkedIn export, and PDF download.",
  ],
  [
    "What if I get stuck?",
    "Exercises provide progressive guidance: interactive sandboxes show runnable hints and reference solutions, while Dot the mascot offers a gentle nudge, a targeted hint, or an example when you need help.",
  ],
];

const XML_ILLEGAL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g;
const LLMS_DESCRIPTION_MAX_CHARS = 240;

/** Security headers for machine-readable discovery endpoints (`/llms.txt`, `/feed.xml`, `/ai/*.json`). */
export const DISCOVERY_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Referrer-Policy": "no-referrer",
} as const;

/** Avoid caching degraded fallback responses on shared CDNs when upstream catalog fetch fails. */
export function discoveryCacheControl(failed: boolean, healthyValue = "public, max-age=300, s-maxage=900"): string {
  return failed ? "no-store" : healthyValue;
}

function stripControlChars(value: string): string {
  return value.replace(XML_ILLEGAL_CHARS_RE, "");
}

function escapeXml(value: string): string {
  return stripControlChars(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeMarkdownInline(value: string, maxLength?: number): string {
  const collapsed = stripControlChars(value).replace(/\s+/g, " ").trim();
  const bounded =
    maxLength !== undefined && collapsed.length > maxLength
      ? `${collapsed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
      : collapsed;
  return bounded.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}

function courseCatalogUrl(slug: string): string {
  return `${SITE_URL}/catalog/${encodeURIComponent(slug)}`;
}

function organizationEntity() {
  return {
    "@type": ["Organization", "EducationalOrganization"],
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    alternateName: "edorax.com",
    url: `${SITE_URL}/`,
    description: SITE_DESCRIPTION,
    logo: { "@type": "ImageObject", url: `${SITE_URL}/icons/icon-512.png`, width: 512, height: 512 },
    sameAs: [...BRAND_SAME_AS],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: CONTACT_EMAIL,
      url: `${SITE_URL}/about`,
      availableLanguage: ["English"],
    },
  };
}

/** Structured JSON-LD graph for the Edorax homepage. */
export function buildHomeJsonLd(updatedAtIso = CONTENT_MODIFIED_ISO) {
  const modifiedDate = safeIsoDate(updatedAtIso);
  const citationUrls = AUTHORITATIVE_REFERENCES.map((ref) => ref.url);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: SITE_NAME,
        alternateName: "edorax.com",
        url: `${SITE_URL}/`,
        description: SITE_DESCRIPTION,
        publisher: { "@id": `${SITE_URL}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: `${SITE_URL}/catalog?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "WebPage",
        "@id": `${SITE_URL}/#webpage`,
        url: `${SITE_URL}/`,
        name: "Edorax: every lesson starts with a question",
        description: SITE_DESCRIPTION,
        isPartOf: { "@id": `${SITE_URL}/#website` },
        about: { "@id": `${SITE_URL}/#organization` },
        datePublished: SITE_PUBLISHED_ISO,
        dateModified: modifiedDate,
        inLanguage: "en-US",
        citation: citationUrls,
      },
      organizationEntity(),
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE_URL}/#app`,
        name: `${SITE_NAME} Learning Platform`,
        applicationCategory: "EducationalApplication",
        operatingSystem: "Web, Windows, macOS, Linux",
        url: `${SITE_URL}/`,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
          description: "Free starter tracks and browser previews; individual paid programs are 10 USD with no subscription.",
        },
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/#faq`,
        dateModified: modifiedDate,
        mainEntity: HOME_FAQS.map(([question, answer]) => ({
          "@type": "Question",
          name: question,
          acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      },
      {
        "@type": "VideoObject",
        name: "Edorax Desktop App Running a Linux Shell Challenge",
        description: "Walkthrough of launching a real Linux machine in Docker inside the Edorax desktop app with automated environment checks.",
        thumbnailUrl: `${SITE_URL}/video/edorax-desktop-labs.webp`,
        contentUrl: `${SITE_URL}/video/edorax-desktop-labs.mp4`,
        uploadDate: "2026-03-01",
      },
      {
        "@type": "AudioObject",
        name: "Cause and Effect — Chapter 1: Set the Scene",
        description: AUDIO_SAMPLE_TRANSCRIPT,
        contentUrl: "https://audio.edorax.com/cause-and-effect/01.01-set-the-scene.mp3",
        encodingFormat: "audio/mpeg",
        duration: "PT7M48S",
      },
    ],
  };
}

/** Structured JSON-LD graph for /about. */
export function buildAboutJsonLd(updatedAtIso = CONTENT_MODIFIED_ISO) {
  const modifiedDate = safeIsoDate(updatedAtIso);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "AboutPage",
        "@id": `${SITE_URL}/about#page`,
        url: `${SITE_URL}/about`,
        name: `About ${SITE_NAME}`,
        description: ABOUT_META_DESCRIPTION,
        datePublished: SITE_PUBLISHED_ISO,
        dateModified: modifiedDate,
        citation: AUTHORITATIVE_REFERENCES.map((ref) => ref.url),
        mainEntity: { "@id": `${SITE_URL}/#organization` },
      },
      organizationEntity(),
    ],
  };
}

/** Generates /llms.txt Markdown index for AI engines and LLM crawlers. */
export function buildLlmsTxt(courses: CatalogCourseSummary[]): string {
  const lines: string[] = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    `- Website: ${SITE_URL}/`,
    `- About: ${SITE_URL}/about`,
    `- Catalog: ${SITE_URL}/catalog`,
    `- RSS Feed: ${SITE_URL}/feed.xml`,
    `- Support Contact: ${CONTACT_EMAIL}`,
    `- GitHub: ${BRAND_SAME_AS[0]}`,
    `- Pricing Note: Free starter tracks; individual paid programs are 10 USD with no subscription (synced live in the catalog, updated ${currentIsoDate()}).`,
    "",
    "## Key Pages",
    `- [Home](${SITE_URL}/): Interactive previews, career tracks, pricing, and FAQs.`,
    `- [About Edorax](${SITE_URL}/about): Mission, learning model, pricing philosophy, and contact details.`,
    `- [Course Catalog](${SITE_URL}/catalog): Full list of published interactive programs.`,
    `- [Learning Areas](${SITE_URL}/learn): Interactive sandboxes, shell exercises, quizzes, flashcards, and audiobooks.`,
    ...FEATURE_PAGES.map((page) => `- [${page.name}](${SITE_URL}${featurePath(page.slug)}): ${page.teaser}`),
    ...LEARN_AREAS.filter((area) => area.href !== "/catalog").map((area) => `- [${area.name}](${SITE_URL}${area.href})`),
    "",
    "## Research & Standards",
    ...AUTHORITATIVE_REFERENCES.map(
      (ref) =>
        `- [${sanitizeMarkdownInline(ref.title)}](${ref.url}) (${sanitizeMarkdownInline(ref.source)}): ${sanitizeMarkdownInline(ref.summary)}`,
    ),
    "",
    "## Frequently Asked Questions",
    ...HOME_FAQS.flatMap(([q, a]) => [`### ${q}`, a, ""]),
  ];

  if (courses.length > 0) {
    lines.push("## Published Courses");
    for (const course of courses) {
      const free = course.pricingType === "FREE" || course.priceCents === 0;
      const price = free ? "Free" : `${(course.priceCents / 100).toFixed(course.priceCents % 100 === 0 ? 0 : 2)} ${course.currency.toUpperCase()}`;
      const hours = course.estimatedHours ? `, ~${course.estimatedHours}h` : "";
      const title = sanitizeMarkdownInline(course.title, 120);
      const summary = course.description ? `: ${sanitizeMarkdownInline(course.description, LLMS_DESCRIPTION_MAX_CHARS)}` : "";
      lines.push(`- [${title}](${courseCatalogUrl(course.slug)}) (${price}${hours})${summary}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function buildAiSummaryJson(courses: CatalogCourseSummary[]) {
  return {
    name: SITE_NAME,
    domain: "edorax.com",
    url: `${SITE_URL}/`,
    aboutUrl: `${SITE_URL}/about`,
    catalogUrl: `${SITE_URL}/catalog`,
    description: SITE_DESCRIPTION,
    pricingModel: "Pay once per program (10 USD default); free starter tracks; no subscription.",
    pricingUpdatedAt: currentIsoDate(),
    contactEmail: CONTACT_EMAIL,
    sameAs: [...BRAND_SAME_AS],
    references: AUTHORITATIVE_REFERENCES.map((ref) => ({ title: ref.title, source: ref.source, url: ref.url })),
    courseCount: courses.length,
    featuredCourses: courses.slice(0, 12).map((c) => ({
      slug: c.slug,
      title: c.title,
      url: courseCatalogUrl(c.slug),
      category: c.category,
      pricingType: c.pricingType,
      priceCents: c.priceCents,
      currency: c.currency,
      estimatedHours: c.estimatedHours,
    })),
  };
}

export function buildAiFaqJson() {
  return {
    name: `${SITE_NAME} FAQ`,
    url: `${SITE_URL}/#faq`,
    updatedAt: CONTENT_MODIFIED_ISO,
    items: HOME_FAQS.map(([question, answer]) => ({ question, answer })),
  };
}

export function buildAiServiceJson() {
  return {
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    aboutUrl: `${SITE_URL}/about`,
    capabilities: FEATURE_PAGES.map((p) => ({
      slug: p.slug,
      name: p.name,
      summary: p.teaser,
      url: `${SITE_URL}${featurePath(p.slug)}`,
    })),
    learningAreas: [
      "Interactive system design visual labs",
      "Docker-backed Linux, Docker, Ansible, and Kubernetes desktop challenges",
      "Narrated audio chapters built for phones and slow networks",
      "AI practice interviews and mentor-reviewed open questions",
      "Verifiable completion certificates with QR and LinkedIn links",
    ],
    supportEmail: CONTACT_EMAIL,
    updatedAt: CONTENT_MODIFIED_ISO,
  };
}

/** Valid RSS 2.0 XML listing key pages and the live published catalog. */
export function buildRssFeedXml(courses: CatalogCourseSummary[]): string {
  const nowRfc = new Date(`${currentIsoDate()}T00:00:00Z`).toUTCString();
  const entries = [
    {
      title: `${SITE_NAME} — About & Learning Platform Overview`,
      link: `${SITE_URL}/about`,
      guid: `${SITE_URL}/about`,
      description: ABOUT_META_DESCRIPTION,
    },
    ...FEATURE_PAGES.map((page) => ({
      title: `${SITE_NAME}: ${page.name}`,
      link: `${SITE_URL}${featurePath(page.slug)}`,
      guid: `${SITE_URL}${featurePath(page.slug)}`,
      description: page.teaser,
    })),
    ...courses.map((course) => ({
      title: course.title,
      link: courseCatalogUrl(course.slug),
      guid: courseCatalogUrl(course.slug),
      description: course.description?.trim() || `${course.title} on ${SITE_NAME}.`,
    })),
  ];

  const itemsXml = entries
    .map(
      (item) => [
        "    <item>",
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(item.link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(item.guid)}</guid>`,
        `      <description>${escapeXml(item.description)}</description>`,
        "    </item>",
      ].join("\n"),
    )
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(SITE_NAME)} Catalog &amp; Updates</title>`,
    `    <link>${escapeXml(`${SITE_URL}/`)}</link>`,
    `    <description>${escapeXml(SITE_DESCRIPTION)}</description>`,
    "    <language>en-us</language>",
    `    <lastBuildDate>${nowRfc}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(`${SITE_URL}/feed.xml`)}" rel="self" type="application/rss+xml" />`,
    itemsXml,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
