"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, BookOpen, Brain, Briefcase, Check, ChevronRight, Clock, Cloud, Code2, Route, Star, Wallet, type LucideIcon } from "lucide-react";
import s from "./home-tracks.module.css";

export type TrackCourse = { id: string; slug: string; title: string; hours: number; free: boolean; priceLabel: string };
export type TrackView = {
  id: string;
  title: string;
  line: string;
  courses: TrackCourse[];
  /** The price of all paid courses together, or null when they are not all in one currency. */
  totalLabel: string | null;
};

/** Icon of each role. A role without one gets a plain route icon. */
const ROLE_ICONS: Record<string, LucideIcon> = { cloud: Cloud, ai: Brain, swe: Code2, career: Briefcase };

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function hoursOf(track: TrackView) {
  return track.courses.reduce((sum, c) => sum + c.hours, 0);
}

/** "What do you want to become?": pick a role and see its courses in order, with hours and price. Everything comes from the live catalog. */
export function CareerTracks({ tracks }: { tracks: TrackView[] }) {
  const [id, setId] = useState(tracks[0]?.id);
  const track = tracks.find((t) => t.id === id) ?? tracks[0];
  const first = track?.courses[0];
  if (!track || !first) return null;
  const hours = hoursOf(track);

  return (
    <section id="tracks" className={s.band}>
      <div className={s.wrap}>
        <span className={s.eyebrow}>
          <Star size={14} aria-hidden="true" />
          Career tracks
        </span>
        <h2 className={s.title}>
          What do you want to <span className={s.mark}>become?</span>
        </h2>
        <p className={s.sub}>Pick a role. See the modules in order, how long it takes and what it costs.</p>

        <div className={s.layout}>
          <div className={s.roles} role="radiogroup" aria-label="Pick a role">
            {tracks.map((t) => {
              const on = t.id === track.id;
              const Icon = ROLE_ICONS[t.id] ?? Route;
              return (
                <button key={t.id} type="button" role="radio" aria-checked={on} className={on ? s.roleOn : s.role} onClick={() => setId(t.id)}>
                  <span className={s.roleIcon}>
                    <Icon size={24} aria-hidden="true" />
                  </span>
                  <span className={s.roleText}>
                    <span className={s.roleTitle}>{t.title}</span>
                    <span className={s.roleMeta}>
                      {plural(t.courses.length, "course")} &middot; {plural(hoursOf(t), "hour")}
                    </span>
                  </span>
                  {on ? (
                    <span className={s.check} aria-hidden="true">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  ) : (
                    <ChevronRight size={20} className={s.chev} aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          <div className={s.card} aria-live="polite">
            <div className={s.cardHead}>
              <div className={s.cardIntro}>
                <h3 className={s.trackTitle}>{track.title}</h3>
                <p className={s.trackLine}>{track.line}</p>
              </div>
              <div className={s.stats}>
                <div className={s.stat}>
                  <BookOpen size={16} className={s.statIcon} aria-hidden="true" />
                  <span className={s.statValue}>{track.courses.length}</span>
                  <span className={s.statLabel}>{track.courses.length === 1 ? "Module" : "Modules"}</span>
                </div>
                <div className={s.stat}>
                  <Clock size={16} className={s.statIcon} aria-hidden="true" />
                  <span className={s.statValue}>{hours}</span>
                  <span className={s.statLabel}>{hours === 1 ? "Hour" : "Hours"}</span>
                </div>
                {track.totalLabel ? (
                  <div className={s.stat}>
                    <Wallet size={16} className={s.statIcon} aria-hidden="true" />
                    <span className={s.statValue}>{track.totalLabel}</span>
                    <Link href="/catalog" className={s.statLabel} style={{ color: "#2434E0", textDecoration: "none", fontWeight: 700 }}>
                      Live Total
                    </Link>
                  </div>
                ) : null}
              </div>
            </div>

            <h4 className={s.roadTitle}>Your Learning Roadmap</h4>

            <ol className={s.road}>
              {track.courses.map((c, i) => (
                <li key={c.id}>
                  <span className={i === 0 ? s.numOn : s.num} aria-hidden="true">
                    {i + 1}
                  </span>
                  <Link href={`/catalog/${c.slug}`} className={i === 0 ? s.stepOn : s.step}>
                    <span className={s.stepMain}>
                      <span className={s.stepTitle}>{c.title}</span>
                      <span className={s.stepMeta}>
                        {c.hours > 0 ? (
                          <>
                            <Clock size={13} aria-hidden="true" />
                            {plural(c.hours, "hour")}
                            <span aria-hidden="true">&middot;</span>
                          </>
                        ) : null}
                        <span className={c.free ? s.free : undefined}>{c.priceLabel}</span>
                      </span>
                    </span>
                    <span className={s.stepEnd}>
                      {i === 0 ? (
                        <span className={s.startBtn}>
                          Start Learning <ArrowRight size={16} aria-hidden="true" />
                        </span>
                      ) : null}
                      <ChevronRight size={20} className={s.chev} aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>

            <div className={s.cta}>
              <span className={s.ctaText}>
                <strong>Ready to start your journey?</strong>
                <span>
                  Begin with {first.title}. Live pricing synced from the catalog &middot;{" "}
                  <Link href="/catalog" style={{ color: "#2434E0" }}>View live catalog</Link>
                </span>
              </span>
              <Link href={`/catalog/${first.slug}`} className={s.startBtn}>
                Start Learning <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
