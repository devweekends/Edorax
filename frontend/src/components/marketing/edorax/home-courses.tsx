"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ArrowRight, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Flame, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { CourseCover } from "@/components/learn/course-cover";
import type { CourseCategory } from "@/shared/domain/enums";
import s from "./home-courses.module.css";

export type CourseTone = "tech" | "cloud" | "soft";

export type CourseCard = {
  id: string;
  slug: string;
  title: string;
  /** The course's own cover. Null falls back to the same generated cover the course page shows. */
  coverUrl: string | null;
  category: CourseCategory;
  tone: CourseTone;
  categoryLabel: string;
  /** The skill chips this course belongs to. Empty when it only shows under All. */
  skills: string[];
  difficulty: string | null;
  instructorName: string | null;
  hours: number;
  chapters: number;
  free: boolean;
  priceLabel: string;
  priceCents: number;
  ratingAverage: number | null;
  ratingCount: number;
  /** Lowercase title, instructor, subcategory, tags and skills, for the search box. */
  searchText: string;
};

const SORTS = [
  { value: "popular", label: "Most Popular" },
  { value: "rating", label: "Top Rated" },
  { value: "title", label: "A to Z" },
  { value: "price", label: "Price: Low to High" },
] as const;
type SortKey = (typeof SORTS)[number]["value"];
type PriceFilter = "all" | "free" | "paid";

const CATEGORY_ORDER: CourseCategory[] = ["TECH", "CLOUD_DEVOPS", "SOFT_SKILLS"];
/** How many cards the home page shows at once. 12 fills whole rows at 4, 3 and 2 columns; "View all courses" opens the full catalog. */
export const HOME_COURSE_LIMIT = 12;
const LEVEL_ORDER = ["beginner", "medium", "advanced"];
const AVATAR_TONES = ["avatarBlue", "avatarNavy", "avatarYellow", "avatarSky"] as const;

function sortCourses(courses: CourseCard[], sort: SortKey): CourseCard[] {
  // The server already sends the courses in "most popular" order.
  if (sort === "popular") return courses;
  const byTitle = (a: CourseCard, b: CourseCard) => a.title.localeCompare(b.title);
  const list = [...courses];
  if (sort === "title") return list.sort(byTitle);
  if (sort === "price") return list.sort((a, b) => a.priceCents - b.priceCents || byTitle(a, b));
  return list.sort((a, b) => (b.ratingAverage ?? 0) - (a.ratingAverage ?? 0) || b.ratingCount - a.ratingCount || byTitle(a, b));
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

/** The same name always gets the same avatar colour. */
function avatarTone(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

/** "Explore courses": every published course, with skill chips, search, filters and sorting. Everything comes from the live catalog. */
export function TopCourses({ courses, skills, notice }: { courses: CourseCard[]; skills: string[]; notice?: string }) {
  const [skill, setSkill] = useState("All");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("popular");
  const [price, setPrice] = useState<PriceFilter>("all");
  const [level, setLevel] = useState("all");
  const [type, setType] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);

  // Filter options come from the courses themselves, and a group with nothing to choose from is left out.
  const levels = useMemo(() => {
    const found = [...new Set(courses.map((c) => c.difficulty).filter((value): value is string => Boolean(value)))];
    return found.sort((a, b) => {
      const rank = (value: string) => (LEVEL_ORDER.includes(value.toLowerCase()) ? LEVEL_ORDER.indexOf(value.toLowerCase()) : LEVEL_ORDER.length);
      return rank(a) - rank(b) || a.localeCompare(b);
    });
  }, [courses]);
  const types = useMemo(
    () => CATEGORY_ORDER.flatMap((value) => {
      const match = courses.find((c) => c.category === value);
      return match ? [{ value, label: match.categoryLabel }] : [];
    }),
    [courses],
  );
  const showPrice = courses.some((c) => c.free) && courses.some((c) => !c.free);
  const showLevel = levels.length > 1;
  const showType = types.length > 1;
  const hasFilters = showPrice || showLevel || showType;

  const shown = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matching = courses.filter(
      (c) =>
        (skill === "All" || c.skills.includes(skill)) &&
        (price === "all" || (price === "free") === c.free) &&
        (level === "all" || c.difficulty === level) &&
        (type === "all" || c.category === type) &&
        tokens.every((token) => c.searchText.includes(token)),
    );
    return sortCourses(matching, sort);
  }, [courses, skill, query, sort, price, level, type]);

  const visible = shown.slice(0, HOME_COURSE_LIMIT);
  const activeFilters = [price !== "all", level !== "all", type !== "all"].filter(Boolean).length;
  const dirty = skill !== "All" || query !== "" || sort !== "popular" || activeFilters > 0;
  const clearAll = () => {
    setSkill("All");
    setQuery("");
    setSort("popular");
    setPrice("all");
    setLevel("all");
    setType("all");
  };

  // The Filters panel closes on Escape or a click outside it.
  const filtersRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!filtersOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!filtersRef.current?.contains(event.target as Node)) setFiltersOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFiltersOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [filtersOpen]);

  // The Sort by menu: closes on Escape or a click outside, and opens with the current choice focused.
  const sortRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sortOpen) return;
    sortRef.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.focus();
    const onDown = (event: MouseEvent) => {
      if (!sortRef.current?.contains(event.target as Node)) setSortOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setSortOpen(false);
      sortRef.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [sortOpen]);
  const onSortKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
    const at = options.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "ArrowDown" ? (at + 1) % options.length : (at - 1 + options.length) % options.length;
    options[next]?.focus();
  };

  // The chip row scrolls sideways when the chips do not fit; arrows appear only when there is more to see.
  const rail = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const measure = useCallback(() => {
    const el = rail.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, skills.length]);
  const scrollRail = (direction: 1 | -1) => {
    const el = rail.current;
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: calm ? "auto" : "smooth" });
  };

  return (
    <section id="courses" className={s.band}>
      <div className={s.wrap}>
        <span className={s.eyebrow}>
          <Sparkles size={14} aria-hidden="true" />
          Explore catalog
        </span>
        <h2 className={s.title}>
          Learn skills. Build things. Get <span className={s.mark}>better.</span>
        </h2>
        <p className={s.sub}>Practical, hands-on programs designed to take you from learning to doing.</p>

        {courses.length === 0 ? (
          <p className={s.notice} role="status">
            {notice ?? "No courses are available yet. Check back soon."}{" "}
            <Link href="/catalog" className={s.viewAll}>
              Browse the catalog <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </p>
        ) : (
          <>
            <div className={s.chipsRow}>
              {canLeft ? (
                <button type="button" className={s.railArrow} onClick={() => scrollRail(-1)} aria-label="Show previous skills">
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
              ) : null}
              <div className={s.chips} ref={rail} onScroll={measure} role="group" aria-label="Filter by skill">
                {["All", ...skills].map((label) => (
                  <button key={label} type="button" aria-pressed={skill === label} className={skill === label ? s.chipOn : s.chip} onClick={() => setSkill(label)}>
                    {label === "All" ? "All Tracks" : label}
                    {label === "All" ? <span className={s.chipCount}>{courses.length}</span> : null}
                  </button>
                ))}
              </div>
              {canRight ? (
                <button type="button" className={s.railArrow} onClick={() => scrollRail(1)} aria-label="Show more skills">
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className={s.controls}>
              <form
                role="search"
                action="/catalog"
                method="get"
                onSubmit={(event) => event.preventDefault()}
                toolname="search_edorax_catalog"
                tooldescription="Search Edorax interactive tracks, skills, shell labs, and topics by keyword."
                className={s.search}
              >
                <Search size={20} aria-hidden="true" />
                <input
                  type="search"
                  name="q"
                  className={s.searchInput}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search tracks, skills, or topics..."
                  aria-label="Search tracks, skills, or topics"
                  toolparamdescription="Keyword, technology, or skill to search for (e.g., Docker, system design, Linux)"
                  maxLength={120}
                  autoComplete="off"
                />
              </form>

              {hasFilters ? (
                <div className={s.filters} ref={filtersRef}>
                  <button
                    type="button"
                    className={s.control}
                    onClick={() => { setSortOpen(false); setFiltersOpen((open) => !open); }}
                    aria-expanded={filtersOpen}
                    aria-controls="home-course-filters"
                  >
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    Filters
                    {activeFilters > 0 ? <span className={s.chipCount}>{activeFilters}</span> : null}
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                  {filtersOpen ? (
                    <div id="home-course-filters" className={s.panel} role="group" aria-label="Filter courses">
                      {showPrice ? (
                        <label className={s.field}>
                          <span>Price</span>
                          <select value={price} onChange={(event) => setPrice(event.target.value as PriceFilter)}>
                            <option value="all">Any price</option>
                            <option value="free">Free</option>
                            <option value="paid">Paid</option>
                          </select>
                        </label>
                      ) : null}
                      {showLevel ? (
                        <label className={s.field}>
                          <span>Level</span>
                          <select value={level} onChange={(event) => setLevel(event.target.value)}>
                            <option value="all">Any level</option>
                            {levels.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      {showType ? (
                        <label className={s.field}>
                          <span>Type</span>
                          <select value={type} onChange={(event) => setType(event.target.value)}>
                            <option value="all">Any type</option>
                            {types.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      <button type="button" className={s.clear} onClick={() => { setPrice("all"); setLevel("all"); setType("all"); }} disabled={activeFilters === 0}>
                        Clear filters
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className={s.sortWrap} ref={sortRef}>
                <button
                  type="button"
                  className={`${s.control} ${s.sortBtn}`}
                  aria-haspopup="listbox"
                  aria-expanded={sortOpen}
                  aria-controls="home-course-sort"
                  onClick={() => {
                    setFiltersOpen(false);
                    setSortOpen((open) => !open);
                  }}
                >
                  <span className={s.sortLabel}>Sort by:</span>
                  <span className={s.sortValue}>{SORTS.find((option) => option.value === sort)?.label}</span>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
                {sortOpen ? (
                  <div id="home-course-sort" className={s.menu} role="listbox" aria-label="Sort courses" onKeyDown={onSortKey}>
                    {SORTS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        role="option"
                        aria-selected={sort === option.value}
                        className={sort === option.value ? s.optionOn : s.option}
                        onClick={() => {
                          setSort(option.value);
                          setSortOpen(false);
                        }}
                      >
                        {option.label}
                        {sort === option.value ? <Check size={16} aria-hidden="true" /> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className={s.bar}>
              <h3 className={s.barTitle}>
                <Flame size={26} className={s.flame} aria-hidden="true" />
                {sort === "popular" ? "Popular Tracks" : "Featured Tracks"}
              </h3>
              <Link href="/catalog" className={s.viewAll}>
                View full catalog <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>

            <p className="sr-only" aria-live="polite">
              {plural(visible.length, "track")} shown
            </p>

            {shown.length === 0 ? (
              <p className={s.notice}>
                No tracks match your search.{" "}
                <button type="button" className={s.inlineClear} onClick={clearAll}>
                  Clear filters
                </button>
              </p>
            ) : (
              <ul className={s.grid}>
                {visible.map((c) => {
                  const hours = c.hours > 0 ? plural(c.hours, "hour") : null;
                  const chapters = c.chapters > 0 ? plural(c.chapters, "chapter") : null;
                  return (
                    <li key={c.id}>
                      <Link href={`/catalog/${c.slug}`} className={s.card}>
                        <span className={s.media}>
                          <CourseCover coverUrl={c.coverUrl} title={c.title} className={s.cover} />
                          <span className={`${s.pill} ${s[c.tone]}`}>{c.categoryLabel}</span>
                          <span className={c.free ? s.badgeFree : s.badgePrice}>{c.priceLabel}</span>
                        </span>
                        <span className={s.body}>
                          <span className={s.cardTitle}>{c.title}</span>
                          {hours || chapters ? (
                            <span className={s.meta}>
                              {hours ? (
                                <span className={s.metaItem}>
                                  <Clock size={14} aria-hidden="true" />
                                  {hours}
                                </span>
                              ) : null}
                              {hours && chapters ? <span aria-hidden="true">&middot;</span> : null}
                              {chapters ? (
                                <span className={s.metaItem}>
                                  <BookOpen size={14} aria-hidden="true" />
                                  {chapters}
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </span>
                        <span className={s.foot}>
                          {c.instructorName ? (
                            <span className={s.by}>
                              <span className={`${s.avatar} ${s[avatarTone(c.instructorName)]}`} aria-hidden="true">
                                {initials(c.instructorName)}
                              </span>
                              <span className={s.byName}>by {c.instructorName}</span>
                            </span>
                          ) : (
                            <span />
                          )}
                          <span className={s.go} aria-hidden="true">
                            <ArrowRight size={16} />
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
