import Link from "next/link";
import { Dot } from "@/components/brand/dot";
import { Wordmark } from "@/components/brand/wordmark";
import { AUTHORITATIVE_REFERENCES, BRAND_SAME_AS, CONTACT_EMAIL } from "@/lib/geo";
import { FEATURE_PAGES, featurePath } from "./feature-pages";
import { GUIDES, guidePath } from "./guides";
import s from "./about-page.module.css";

export type AboutPageStats = {
  courseCount: number;
  totalHours: number;
  visualLabCount: number;
  shellLabCount: number;
};

const LOOP_STEPS = [
  {
    code: "01",
    title: "Question first",
    body: "Every chapter starts with a prompt to think through before reading the explanation.",
  },
  {
    code: "02",
    title: "Run & break it",
    body: "Test architectures on visual boards or run commands on real isolated Linux machines.",
  },
  {
    code: "03",
    title: "Hear it anywhere",
    body: "Play compact audio chapters at roughly 4 minutes per megabyte at up to 4x speed.",
  },
  {
    code: "04",
    title: "Prove you got it",
    body: "Pass the quizzes and capstone checks to unlock a verifiable completion certificate.",
  },
] as const;

const PRINCIPLES = [
  {
    title: "Active beats passive",
    body: "Watching a video feels like progress until you open a blank terminal. Starting with a question forces recall before explanation, so the idea sticks when you actually need it.",
  },
  {
    title: "Real tools, not fill-in-the-blanks",
    body: "System design boards run live traffic, latency, and failure checks. Shell challenges spin up fresh Linux containers in Docker through the free Edorax desktop app.",
  },
  {
    title: "Built for phones and slower connections",
    body: "Chapters load fast, offline-ready audio streams at roughly 4 minutes per megabyte, and voice tutors work smoothly whether you speak out loud or type.",
  },
  {
    title: "Proof that means something",
    body: "Certificates are earned by completing chapters, passing quizzes, and clearing automated capstone checks—backed by a public verification link, QR code, and PDF export.",
  },
] as const;

const PRODUCT_AREAS = [
  {
    tag: "Courses",
    title: "Interactive chapters",
    body: "Read, play with inline visual sandboxes, listen to narration, and pass chapter quizzes across software, cloud, AI, and career tracks.",
    href: "/catalog",
    cta: "Browse catalog",
  },
  {
    tag: "Visual labs",
    title: "Architecture boards",
    body: "Place services, caches, queues, and regions on a board, inject failures, and watch automated checks explain every pass or fail.",
    href: "/labs",
    cta: "Open visual labs",
  },
  {
    tag: "Shell labs",
    title: "Real Linux challenges",
    body: "Run real commands across Linux, Docker, Ansible, and Kubernetes scenarios inside the free desktop app with machine-level checks.",
    href: "/labs/shell",
    cta: "See shell labs",
  },
  {
    tag: "Audiobooks",
    title: "Narrated course shelf",
    body: "Listen to full courses chapter by chapter with persistent progress, 15-second skip, sleep timer, and speed controls built for mobile networks.",
    href: "/audiobooks",
    cta: "Open audiobooks",
  },
  {
    tag: "On-call tutors",
    title: "Voice & interview practice",
    body: "Practise technical interviews, walkthroughs, scenarios, and recall drills with an interactive tutor that follows up on your answers.",
    href: "/voice",
    cta: "Explore voice tutors",
  },
  {
    tag: "Cohorts",
    title: "For instructors",
    body: "Claude drafts a first review of every written answer and question reply from your rubric; nothing reaches a learner until you approve.",
    href: "/features/for-instructors",
    cta: "See instructor tools",
  },
] as const;

function formatCount(n: number) {
  return n.toLocaleString("en-US");
}

export function AboutPageView({
  dashboardHref = null,
  stats,
}: {
  dashboardHref?: string | null;
  stats: AboutPageStats;
}) {
  const numberItems =
    stats.courseCount > 0
      ? [
          { value: formatCount(stats.courseCount), label: "courses, tech and career skills" },
          { value: formatCount(stats.totalHours), label: "hours of hands-on learning" },
          { value: formatCount(stats.visualLabCount), label: "visual labs right in your browser" },
          { value: formatCount(stats.shellLabCount), label: "shell labs on real Linux machines" },
        ]
      : [
          { value: formatCount(stats.visualLabCount), label: "visual labs right in your browser" },
          { value: formatCount(stats.shellLabCount), label: "shell labs on real Linux machines" },
          { value: "~4 min", label: "chapter audio per megabyte" },
          { value: "$10", label: "per paid course, no subscription" },
        ];

  return (
    <div className={s.root}>
      <header className={s.header}>
        <div className={s.headerWrap}>
          <Link href="/" aria-label="Edorax home" className={s.logo}>
            <Wordmark tone="light" height={30} />
          </Link>
          <nav aria-label="Primary" className={s.nav}>
            <Link href="/catalog" className={s.navLink}>Courses</Link>
            <Link href="/labs" className={`${s.navLink} ${s.hideSm}`}>Labs</Link>
            <Link href="/#pricing" className={`${s.navLink} ${s.hideSm}`}>Pricing</Link>
            <Link href={dashboardHref ?? "/login"} className={s.navLink}>
              {dashboardHref ? "Dashboard" : "Sign in"}
            </Link>
            <Link href="/catalog" className={`${s.btnSmall} ${s.hideSm}`}>Browse courses</Link>
          </nav>
        </div>
      </header>

      <main id="main-content">
        <section className={s.hero}>
          <div className={s.heroWrap}>
            <div>
              <div className={s.eyebrow}>About Edorax</div>
              <h1 className={s.h1}>
                Learn by running it, <span className={s.mark}>not just watching.</span>
              </h1>
              <p className={s.lead}>
                Edorax is an interactive technical learning platform built around active problem-solving. Every chapter starts with a question before showing the answer.
              </p>
              <p className={s.lead}>
                Instead of passive video playlists, learners read short chapters, break architectures on live boards, run real Linux commands, listen to lightweight audio lessons, and earn verifiable certificates.
              </p>
              <div className={s.heroActions}>
                <Link href="/catalog" className={s.btn}>Browse courses</Link>
                <Link href="/labs" className={s.btnGhost}>Try a lab free</Link>
              </div>
              <p className={s.note}>No account needed to try. Free starter courses included.</p>
            </div>

            <div className={s.window}>
              <div className={s.windowBar}>
                <span className={s.windowDots} aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span className={s.address}>edorax.com/how-we-teach</span>
              </div>
              <div className={s.windowBody}>
                <div className={s.windowHead}>
                  <Dot mood="wave" size={64} />
                  <div>
                    <div className={s.windowKicker}>The Edorax loop</div>
                    <h2 className={s.windowTitle}>How every lesson works</h2>
                  </div>
                </div>
                <ol className={s.loopList}>
                  {LOOP_STEPS.map((step) => (
                    <li key={step.code} className={s.loopItem}>
                      <span className={s.loopNum} aria-hidden="true">{step.code}</span>
                      <div>
                        <strong className={s.loopItemTitle}>{step.title}</strong>
                        <p className={s.loopItemBody}>{step.body}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </section>

        <section className={s.numbers} aria-label="Edorax in numbers">
          <div className={s.numbersRow}>
            {numberItems.map((item) => (
              <div key={item.label}>
                <span className={s.bigNum}>{item.value}</span>
                <span className={s.numLabel}>{item.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className={`${s.section} ${s.white}`} aria-labelledby="about-beliefs">
          <div className={s.wrap}>
            <div className={s.head}>
              <div className={s.eyebrow}>How we think about learning</div>
              <h2 id="about-beliefs" className={s.h2}>Four beliefs behind every lesson.</h2>
              <p className={s.line}>Built for engineers who learn fastest by testing real behaviour, asking why it broke, and proving they can fix it.</p>
            </div>
            <ol className={s.principles}>
              {PRINCIPLES.map((item, i) => (
                <li key={item.title} className={s.principle}>
                  <span className={s.stepNum} aria-hidden="true">{i + 1}</span>
                  <h3 className={s.h3}>{item.title}</h3>
                  <p className={s.body}>{item.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={s.section} aria-labelledby="about-product">
          <div className={s.wrap}>
            <div className={s.head}>
              <div className={s.eyebrow}>In the product today</div>
              <h2 id="about-product" className={s.h2}>One workspace, six ways to learn and teach.</h2>
              <p className={s.line}>Move between reading, simulations, real Linux containers, audio, voice practice, and mentor review in one account.</p>
            </div>
            <ul className={s.areas}>
              {PRODUCT_AREAS.map((area) => (
                <li key={area.href}>
                  <Link href={area.href} className={s.areaCard}>
                    <div>
                      <span className={s.areaTag}>{area.tag}</span>
                      <h3 className={s.areaTitle}>{area.title}</h3>
                      <p className={s.areaBody}>{area.body}</p>
                    </div>
                    <span className={s.areaArrow}>{area.cta} →</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={`${s.section} ${s.white}`} aria-labelledby="about-pricing-contact">
          <div className={s.wrap}>
            <div className={s.splitCards}>
              <article className={s.infoCardYellow}>
                <div className={s.eyebrow}>Pricing philosophy</div>
                <h2 id="about-pricing-contact" className={s.h2}>Honest pricing, no subscription.</h2>
                <div className={s.priceRow}>
                  <span className={s.priceTag}>$10 USD</span>
                  <span className={s.priceNote}>per paid course · free starter courses included</span>
                </div>
                <p className={s.body}>
                  Browser previews, visual system design boards, desktop shell labs, and foundational courses are free. Paid courses are priced individually with one-time access—no recurring subscription trap.
                </p>
                <p className={s.freshness}>Pricing is synced live with our catalog.</p>
                <div className={s.inlineLinks}>
                  <Link href="/catalog" className={s.inlineLink}>Browse live courses &amp; prices →</Link>
                  <Link href="/#pricing" className={s.inlineLink}>See pricing details →</Link>
                </div>
              </article>

              <article className={s.infoCard}>
                <div className={s.eyebrow}>Open source &amp; contact</div>
                <h2 className={s.h2}>Built in the open, easy to reach.</h2>
                <p className={s.body}>
                  Edorax is developed transparently on GitHub with direct support for learners and cohort instructors.
                </p>
                <ul className={s.contactList}>
                  <li>
                    <span className={s.contactLabel}>Support &amp; inquiries:</span>
                    <a href={`mailto:${CONTACT_EMAIL}`} className={s.contactLink}>{CONTACT_EMAIL}</a>
                  </li>
                  <li>
                    <span className={s.contactLabel}>Source &amp; releases:</span>
                    <a
                      href={BRAND_SAME_AS[0]}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={s.contactLink}
                    >
                      github.com/devweekends/Edorax
                    </a>
                  </li>
                </ul>
                <div className={s.inlineLinks}>
                  {FEATURE_PAGES.map((page) => (
                    <Link key={page.slug} href={featurePath(page.slug)} className={s.inlineLink}>
                      {page.name}
                    </Link>
                  ))}
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className={s.section} aria-labelledby="about-references">
          <div className={s.wrap}>
            <div className={s.head}>
              <div className={s.eyebrow}>Research &amp; references</div>
              <h2 id="about-references" className={s.h2}>Evidence behind our pedagogy and labs.</h2>
              <p className={s.line}>Grounded in peer-reviewed retrieval-practice research and primary upstream documentation for the engineering stacks learners practise on Edorax.</p>
            </div>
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

        <section className={s.final}>
          <div className={s.finalWrap}>
            <div>
              <h2 className={s.finalTitle}>Try a lesson before you make an account.</h2>
              <p className={s.finalLine}>Open a visual lab, start a free course, or browse the full catalog.</p>
              <div className={s.finalActions}>
                <Link href="/catalog" className={s.btnYellow}>Start learning free</Link>
                <Link href="/labs" className={s.btnLightGhost}>Explore labs</Link>
              </div>
            </div>
            <span className={s.finalDot} aria-hidden="true">
              <Dot mood="cheer" size={148} />
            </span>
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className={s.footerWrap}>
          <Link href="/" aria-label="Edorax home">
            <Wordmark tone="dark" height={26} />
          </Link>
          <nav aria-label="Footer" className={s.footerNav}>
            <Link href="/about">About</Link>
            <Link href="/guides">Guides</Link>
            {GUIDES.map((guide) => (
              <Link key={guide.slug} href={guidePath(guide.slug)}>{guide.name} guide</Link>
            ))}
            {FEATURE_PAGES.map((page) => (
              <Link key={page.slug} href={featurePath(page.slug)}>{page.name}</Link>
            ))}
            <Link href="/catalog">Courses</Link>
            <Link href="/labs">Labs</Link>
            <Link href="/learn">All areas</Link>
            <Link href="/#pricing">Pricing</Link>
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
