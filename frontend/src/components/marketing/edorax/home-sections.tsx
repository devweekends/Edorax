import Link from "next/link";
import type { CatalogCourseSummary } from "@/shared/api/catalog";
import { getHomeCatalogResult } from "@/lib/home-catalog";
import { HOME_SKILLS, skillsForCourse, sortHomeCourses } from "@/lib/home-course-skills";
import { withoutGuidedTracks } from "@/lib/guided-labs";
import { AUTHORITATIVE_REFERENCES, HOME_FAQS } from "@/lib/geo";
import type { CourseCategory } from "@/shared/domain/enums";
import { Dot } from "@/components/brand/dot";
import { TopCourses, type CourseCard, type CourseTone } from "./home-courses";
import { CareerTracks, type TrackView } from "./home-tracks";
import s from "./home-sections.module.css";

// The home page under the hero, built to help a visitor decide: real numbers, a role picker
// with the courses, hours and price, the top courses with a skill filter, the shell labs and
// their launch video, the certificate, pricing and the questions people ask before paying.
// Course data comes from the live catalog, so new courses show up without a code change.
// The Explore courses card and its skill filters are built entirely from catalog data (see
// lib/home-course-skills.ts), with the same eligibility as /catalog. The Career tracks below are
// an editorial, ordered path per role (the role, its order and its slugs are listed here), but
// every title, hour count, price and total in them comes from the catalog, and a
// slug missing from the catalog is skipped.

const SHELL_LABS = [["Linux", 19], ["Docker", 8], ["Ansible", 9], ["Kubernetes", 10]] as const;
const SHELL_LAB_COUNT = SHELL_LABS.reduce((sum, [, n]) => sum + n, 0);

const TRACKS = [
  { id: "cloud", title: "Cloud and DevOps engineer", line: "From how networks work to running real systems on AWS.", slugs: ["networking", "docker-in-practice", "terraform-in-practice", "ansible-in-practice", "aws-in-practice"] },
  { id: "ai", title: "AI engineer", line: "Build with AI, then measure it, trust it and explain it in interviews.", slugs: ["build-with-ai", "rag-eval-harness", "ai-evals-harnesses", "ai-engineering-interview"] },
  { id: "swe", title: "Software engineer", line: "Start free with the web basics, then the ideas real teams use.", slugs: ["html-foundations", "css-fundamentals", "dw-level-1", "software-engineering-concepts", "database-challenges", "system-design"] },
  { id: "career", title: "Career and communication", line: "Say it clearly, work well with people and get the call.", slugs: ["communication", "business-communication", "collaboration", "career-brand", "founder-interviews"] },
];

function isFree(c: CatalogCourseSummary) {
  return c.pricingType === "FREE" || c.priceCents === 0;
}

// Colour and short label of a course card, by the course's broad category.
const CATEGORY_CARD: Record<CourseCategory, { tone: CourseTone; label: string }> = {
  TECH: { tone: "tech", label: "Tech" },
  CLOUD_DEVOPS: { tone: "cloud", label: "Cloud & DevOps" },
  SOFT_SKILLS: { tone: "soft", label: "Soft skills" },
};

/** "$10" for a whole amount, "$9.50" otherwise. */
function formatMoney(cents: number, currency: string) {
  const amount = cents / 100;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount);
  } catch {
    return `${Number.isInteger(amount) ? amount : amount.toFixed(2)} ${currency}`;
  }
}

function cardPrice(c: CatalogCourseSummary) {
  return isFree(c) ? "Free" : formatMoney(c.priceCents, c.currency);
}

function number(n: number) {
  return n.toLocaleString("en-US");
}

function SectionHead({ eyebrow, title, line }: { eyebrow: string; title: string; line?: string }) {
  return (
    <div className={s.head}>
      <div className={s.eyebrow}>{eyebrow}</div>
      <h2 className={s.h2}>{title}</h2>
      {line ? <p className={s.line}>{line}</p> : null}
    </div>
  );
}

export async function CatalogSections() {
  const { courses: catalog, failed } = await getHomeCatalogResult();
  if (catalog.length === 0) {
    // No courses to show, or the API did not answer. Keep the section and say so, instead of
    // leaving a hole in the page.
    return (
      <TopCourses
        courses={[]}
        skills={[]}
        notice={failed ? "We could not load the courses right now. Please try again in a minute, or browse the catalog." : "No courses are available yet. Check back soon."}
      />
    );
  }
  const bySlug = new Map(catalog.map((c) => [c.slug, c]));
  const hours = catalog.reduce((sum, c) => sum + (c.estimatedHours ?? 0), 0);
  const chapters = catalog.reduce((sum, c) => sum + (c.chapterCount ?? 0), 0);

  const tracks: TrackView[] = TRACKS.map((t) => {
    const courses = t.slugs.map((slug) => bySlug.get(slug)).filter((c): c is CatalogCourseSummary => Boolean(c));
    const paid = courses.filter((c) => !isFree(c));
    const currencies = new Set(paid.map((c) => c.currency));
    return {
      id: t.id,
      title: t.title,
      line: t.line,
      courses: courses.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        hours: c.estimatedHours ?? 0,
        free: isFree(c),
        priceLabel: cardPrice(c),
      })),
      // One total, and only when every paid course is priced in the same currency.
      totalLabel: currencies.size > 1 ? null : paid.length === 0 ? "Free" : formatMoney(paid.reduce((sum, c) => sum + c.priceCents, 0), paid[0]!.currency),
    };
  }).filter((t) => t.courses.length >= 2);

  // Every published course /catalog lists (the Dev Weekends guided tracks live under Labs), most
  // popular first. The chips each one belongs to come from its own subcategory, tags and
  // category, the cover is the one its course page shows, and the instructor is the course's
  // own, so nothing here names a course.
  const cards: CourseCard[] = sortHomeCourses(withoutGuidedTracks(catalog)).map((c) => {
    const look = CATEGORY_CARD[c.category] ?? CATEGORY_CARD.TECH;
    const chips = skillsForCourse(c);
    return {
      id: c.id,
      slug: c.slug,
      title: c.title,
      coverUrl: c.coverUrl,
      category: c.category,
      tone: look.tone,
      categoryLabel: look.label,
      skills: chips,
      difficulty: c.difficulty,
      instructorName: c.instructorName,
      hours: c.estimatedHours ?? 0,
      chapters: c.chapterCount ?? 0,
      free: isFree(c),
      priceLabel: cardPrice(c),
      priceCents: isFree(c) ? 0 : c.priceCents,
      ratingAverage: c.ratingAverage,
      ratingCount: c.ratingCount,
      searchText: [c.title, c.instructorName ?? "", c.subcategory ?? "", ...c.tags, ...chips, look.label].join(" ").toLowerCase(),
    };
  });
  const skills = HOME_SKILLS.map((skill) => skill.label).filter((label) => cards.some((c) => c.skills.includes(label)));

  return (
    <>
      <section className={s.numbers} aria-label="Edorax in numbers">
        <div className={s.numbersRow}>
          <div>
            <span className={s.bigNum}>{number(catalog.length)}</span>
            <span className={s.numLabel}>tracks, tech and people skills</span>
          </div>
          <div>
            <span className={s.bigNum}>{number(hours)}</span>
            <span className={s.numLabel}>hours of hands-on learning</span>
          </div>
          <div>
            <span className={s.bigNum}>{SHELL_LAB_COUNT}</span>
            <span className={s.numLabel}>shell labs on real Linux machines</span>
          </div>
          <div>
            <span className={s.bigNum}>{number(chapters)}</span>
            <span className={s.numLabel}>chapters you can read or hear</span>
          </div>
        </div>
      </section>

      {tracks.length > 0 ? <CareerTracks tracks={tracks} /> : null}

      <TopCourses courses={cards} skills={skills} />
    </>
  );
}

/** Shown while the course list loads, so the page below the hero does not jump. */
export function CatalogSectionsFallback() {
  return (
    <div aria-busy="true" style={{ minHeight: "1700px" }}>
      <span className="sr-only" role="status">
        Loading courses
      </span>
    </div>
  );
}

export function ShellLabs() {
  return (
    <section id="labs" className={s.section}>
      <div className={`${s.wrap} ${s.split}`}>
        <div className={s.splitText}>
          <SectionHead eyebrow="Shell labs, free in the desktop app" title="A real Linux machine, on your own computer." line="Press Start. The app builds a fresh machine in Docker, you type real commands, and the checks tick themselves because they look at the machine itself." />
          <ul className={s.labCounts}>
            {SHELL_LABS.map(([name, count]) => (
              <li key={name}>
                <span className={s.labNum}>{count}</span>
                <span className={s.labName}>{name} challenges</span>
              </li>
            ))}
          </ul>
          <div className={s.ctaRow}>
            <Link href="/labs/shell#download" className={s.btn}>
              Get the desktop app
            </Link>
            <span className={s.ctaNote}>Windows, macOS (Apple silicon) and Linux</span>
          </div>
        </div>
        <div className={s.splitMedia}>
          {/* The real launch video. Only the small poster loads until someone presses play. */}
          <video
            className={s.video}
            controls
            playsInline
            preload="none"
            poster="/video/edorax-desktop-labs.webp"
            width={1280}
            height={720}
            aria-label="The Edorax desktop app running a shell lab: real Linux commands, and checks that tick themselves"
          >
            <source src="/video/edorax-desktop-labs.mp4" type="video/mp4" />
            <track kind="captions" srcLang="en" label="English" src="/video/edorax-desktop-labs.vtt" />
          </video>
        </div>
      </div>
    </section>
  );
}

const CERT_STEPS = [
  ["Finish every chapter", "Read, play, listen and answer."],
  ["Pass the checks", "Quizzes, and the capstone check where the course has one."],
  ["Share it", "A link and QR code anyone can use to verify it, Add to LinkedIn, and a PDF."],
] as const;

export function Certificates() {
  return (
    <section id="certificates" className={`${s.section} ${s.white}`}>
      <div className={`${s.wrap} ${s.split}`}>
        <div className={s.splitText}>
          <SectionHead eyebrow="Certificates" title="Proof you did the work." line="Not a badge for showing up. Finish every chapter and pass the checks, and you get a certificate anyone can verify." />
          <ol className={s.certSteps}>
            {CERT_STEPS.map(([title, body], i) => (
              <li key={title}>
                <span className={s.certNum} aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  <strong>{title}</strong>
                  <span>{body}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className={s.splitMedia}>
          {/* A sample from the real certificate renderer, cached by the CDN. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={s.certImg} src="/certificate-preview/verified?sample=home" alt="A sample Edorax certificate of completion: the learner's name, the course, what they completed, and a verify panel with a QR code" width={1536} height={1024} loading="lazy" decoding="async" />
        </div>
      </div>
    </section>
  );
}

export function Pricing() {
  return (
    <section id="pricing" className={s.section}>
      <div className={s.wrap}>
        <SectionHead eyebrow="Pricing" title="Pay for one course at a time." line="No subscription. Start free, and pay only for the course you want next." />
        <div className={s.plans}>
          <div className={s.plan}>
            <span className={s.planName}>Free</span>
            <span className={s.planPrice}>0 USD</span>
            <span className={s.planBody}>HTML, CSS and the Dev Weekends levels, plus every sandbox preview on this page.</span>
            <Link href="/catalog" className={s.btnGhost}>
              Browse free tracks
            </Link>
          </div>
          <div className={`${s.plan} ${s.planMain}`}>
            <span className={s.planTag}>Most learners start here</span>
            <span className={s.planName}>One program</span>
            <span className={s.planPrice}>10 USD</span>
            <span className={s.planBody}>Every chapter, interactive workspace, audio lesson, quiz and certificate for that track.</span>
            <a href="#courses" className={s.btnYellow}>
              Pick a track
            </a>
          </div>
          <div className={s.plan}>
            <span className={s.planName}>Shell labs</span>
            <span className={s.planPrice}>Free</span>
            <span className={s.planBody}>{SHELL_LAB_COUNT} hands-on Linux environments in the desktop app. Sign in and your progress follows you.</span>
            <a href="#labs" className={s.btnGhost}>
              Get the app
            </a>
          </div>
        </div>
        <p style={{ marginTop: "20px", fontSize: "14px", color: "#46507A" }}>
          Live pricing synced from our catalog —{" "}
          <Link href="/catalog" style={{ color: "#2434E0", fontWeight: 700 }}>
            view current pricing
          </Link>
          .
        </p>
      </div>
    </section>
  );
}

/** Peer-reviewed retrieval-practice papers and primary documentation cited for Edorax's pedagogy and labs. */
export function ResearchReferences() {
  return (
    <section id="references" className={`${s.section} ${s.white}`}>
      <div className={s.wrap}>
        <SectionHead
          eyebrow="Research & documentation"
          title="Built on retrieval practice and primary docs."
          line="Every chapter opens with a question because active recall outperforms passive re-reading, and every hands-on lab maps back to official upstream tools."
        />
        <div className={s.refsGrid}>
          {AUTHORITATIVE_REFERENCES.map((ref) => (
            <a
              key={ref.id}
              href={ref.url}
              target="_blank"
              rel="noopener noreferrer"
              className={s.refCard}
            >
              <span className={s.refCategory}>{ref.category}</span>
              <span className={s.refTitle}>{ref.title}</span>
              <span className={s.refSource}>{ref.source}</span>
              <p className={s.refSummary}>{ref.summary}</p>
              <span className={s.refUrl}>Read source &rarr;</span>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

// Native details elements: open and close with no JavaScript, so the page stays light.
export function Faq() {
  return (
    <section id="faq" className={`${s.section} ${s.white}`}>
      <div className={`${s.wrap} ${s.faqWrap}`}>
        <h2 className={s.h2}>Questions before you start</h2>
        <div className={s.faq}>
          {HOME_FAQS.map(([q, a], i) => (
            <details key={q} className={s.faqItem} open={i === 0}>
              <summary className={s.faqQ}>{q}</summary>
              <p className={s.faqA}>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCall() {
  return (
    <section className={s.final}>
      <div className={s.finalWrap}>
        <div>
          <h2 className={s.finalTitle}>Start with one lesson. See where it takes you.</h2>
          <p className={s.finalLine}>No account needed to try. Make one when you want to keep your progress.</p>
          <div className={s.ctaRow}>
            <Link href="/signup" className={s.btnYellow}>
              Start free
            </Link>
            <Link href="/catalog" className={s.btnLightGhost}>
              Browse catalog
            </Link>
          </div>
        </div>
        <span className={s.finalDot} aria-hidden="true">
          <Dot mood="cheer" size={180} />
        </span>
      </div>
    </section>
  );
}
