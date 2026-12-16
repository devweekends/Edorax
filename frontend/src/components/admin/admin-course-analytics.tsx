import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import {
  Activity,
  ArrowUpDown,
  BarChart3,
  CalendarClock,
  CalendarDays,
  CircleCheck,
  Cloud,
  Code,
  FileText,
  Filter,
  GraduationCap,
  Info,
  LayoutGrid,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Star,
  TrendingUp,
  Trophy,
  Users,
} from "lucide-react";
import type {
  CourseAnalyticsCourseRow,
  CourseAnalyticsRatedCourse,
  CourseAnalyticsSort,
  CourseAnalyticsTag,
  CourseAnalyticsTerm,
  CourseAnalyticsTrendPoint,
  CourseAnalyticsView,
} from "@/shared/api/course-analytics";
import { cn } from "@/lib/utils";
import { AdminEmptyState, AdminPageHeader, adminSelectClassName } from "@/components/admin/admin-ui";

// Course analytics for admins. Server-rendered like the Trends page: charts are inline SVG or CSS
// bars, and every filter lives in the URL (the form below is a plain GET), so no client JS is needed.
// Layout: filters, summary, trends, completion rates, rankings, comparison table, then reviews next
// to the list of data that is not tracked yet. Colors come from the project's theme tokens only.

export type CourseAnalyticsSelected = {
  range: string;
  from?: string | undefined;
  to?: string | undefined;
  courseId?: string | undefined;
  category?: string | undefined;
  sort: CourseAnalyticsSort;
};

type IconComponent = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
type Tone = "primary" | "success" | "warning" | "danger";

/** Soft tinted backgrounds behind the section and ranking icons. */
const TONES: Record<Tone, string> = {
  primary: "bg-primary/10 text-primary",
  success: "bg-emerald-500/10 text-emerald-600",
  warning: "bg-amber-500/10 text-amber-600",
  danger: "bg-destructive/10 text-destructive",
};

const RANGE_LABELS: Record<string, string> = { "7": "Last 7 days", "30": "Last 30 days", "90": "Last 90 days", "365": "Last 12 months" };
const CATEGORY_LABELS: Record<string, string> = { TECH: "Tech", SOFT_SKILLS: "Soft skills", CLOUD_DEVOPS: "Cloud & DevOps" };
const SORT_LABELS: Record<CourseAnalyticsSort, string> = {
  enrollments: "Enrollments",
  completions: "Completions",
  completionRate: "Completion rate",
  dropoutRate: "Dropout rate",
  rating: "Average rating",
  reviews: "Reviews",
  studyHours: "Study time",
};

const pct = (value: number | null) => (value === null ? "–" : `${value}%`);
const stars = (value: number | null) => (value === null ? "–" : value.toFixed(1));
function duration(seconds: number | null): string {
  if (seconds === null) return "–";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function IconTile({ icon: Icon, tone = "primary", size = "md" }: { icon: IconComponent; tone?: Tone; size?: "sm" | "md" }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center",
        size === "md" ? "size-10 rounded-xl" : "size-9 rounded-full",
        TONES[tone]
      )}
    >
      <Icon className={size === "md" ? "size-5" : "size-4"} aria-hidden />
    </span>
  );
}

/** The icon for a course row: its category decides the shape, its id picks one of three theme tints. */
const CATEGORY_ICONS: Record<string, IconComponent> = { TECH: Code, SOFT_SKILLS: Users, CLOUD_DEVOPS: Cloud };
const COURSE_TONES: Tone[] = ["primary", "success", "warning"];

function CourseIcon({ course }: { course: Pick<CourseAnalyticsCourseRow, "id" | "category"> }) {
  let hash = 0;
  for (const char of course.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const tone = COURSE_TONES[hash % COURSE_TONES.length] ?? "primary";
  const Icon = CATEGORY_ICONS[course.category] ?? Code;
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", TONES[tone])}>
      <Icon className="size-4" aria-hidden />
    </span>
  );
}

/** A white card with an icon, a title and a subtitle, the building block of the page. */
function Section({
  title,
  description,
  icon,
  tone,
  children,
  className,
}: {
  title: string;
  description?: string;
  icon: IconComponent;
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border border-border/80 bg-card p-4 shadow-sm sm:p-6", className)}>
      <header className="mb-4 flex items-start gap-3">
        <IconTile icon={icon} tone={tone ?? "primary"} />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
        </div>
      </header>
      {children}
    </section>
  );
}

/** A soft box inside a Section, for one chart, list or table of figures. */
function Inner({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("min-w-0 rounded-xl border border-border/70 bg-muted/20 p-4", className)}>{children}</div>;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-background p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Bar({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  const width = max > 0 ? Math.min(Math.max((value / max) * 100, value > 0 ? 2 : 0), 100) : 0;
  return (
    <div role="img" aria-label={label} className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full bg-primary", className)} style={{ width: `${width}%` }} />
    </div>
  );
}

const W = 100;
const H = 30;

function TrendPanel({
  title,
  description,
  points,
  series,
  type,
}: {
  title: string;
  description: string;
  points: CourseAnalyticsTrendPoint[];
  series: Array<{ name: string; pick: (point: CourseAnalyticsTrendPoint) => number; className: string }>;
  type: "bars" | "lines";
}) {
  const max = Math.max(1, ...series.flatMap((entry) => points.map(entry.pick)));
  const step = W / Math.max(points.length, 1);
  const y = (value: number) => H - (value / max) * (H - 1);
  const totals = series.map((entry) => ({ name: entry.name, total: points.reduce((sum, point) => sum + entry.pick(point), 0) }));
  const hasData = totals.some((entry) => entry.total > 0);

  return (
    <Inner>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {series.map((entry, index) => (
          <span key={entry.name} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full bg-current", entry.className)} aria-hidden />
            {entry.name} <span className="font-semibold tabular-nums text-foreground">{totals[index]?.total}</span>
          </span>
        ))}
      </div>
      {hasData ? (
        <>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`${title}: ${totals.map((entry) => `${entry.name} ${entry.total}`).join(", ")}`}
            className="mt-3 h-28 w-full"
          >
            {type === "bars"
              ? points.map((point, index) =>
                  series.map((entry, seriesIndex) => {
                    const value = entry.pick(point);
                    const width = Math.max(step / series.length - 0.2, 0.15);
                    return (
                      <rect
                        key={`${point.date}-${entry.name}`}
                        x={index * step + seriesIndex * (step / series.length)}
                        y={y(value)}
                        width={width}
                        height={Math.max(H - y(value), value > 0 ? 0.5 : 0)}
                        className={cn("fill-current opacity-80", entry.className)}
                      />
                    );
                  })
                )
              : series.map((entry) => (
                  <path
                    key={entry.name}
                    d={points
                      .map((point, index) => `${index === 0 ? "M" : "L"}${(index * step + step / 2).toFixed(2)},${y(entry.pick(point)).toFixed(2)}`)
                      .join(" ")}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    className={entry.className}
                  />
                ))}
            {points.map((point, index) => (
              <rect key={point.date} x={index * step} y={0} width={step} height={H} fill="transparent">
                <title>{`${point.date}: ${series.map((entry) => `${entry.name} ${entry.pick(point)}`).join(", ")}`}</title>
              </rect>
            ))}
          </svg>
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>{points[0]?.date}</span>
            <span>peak {max}</span>
            <span>{points[points.length - 1]?.date}</span>
          </div>
        </>
      ) : (
        <p className="mt-4 rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          Nothing recorded in this window.
        </p>
      )}
    </Inner>
  );
}

/** One of the four ranking cards: an icon, the leader as a big figure, then the next few below it. */
function RankCard({
  title,
  icon,
  tone,
  rows,
  value,
}: {
  title: string;
  icon: IconComponent;
  tone: Tone;
  rows: CourseAnalyticsCourseRow[];
  value: (row: CourseAnalyticsCourseRow) => string;
}) {
  const [top, ...rest] = rows;
  return (
    <div className="min-w-0 rounded-2xl border border-border/80 bg-card p-4 shadow-sm sm:p-5">
      <div className="flex items-center gap-3">
        <IconTile icon={icon} tone={tone} size="sm" />
        <p className="text-sm font-medium">{title}</p>
      </div>
      {top ? (
        <>
          <p className="mt-3 text-3xl font-semibold tabular-nums">{value(top)}</p>
          <p className="mt-0.5 truncate text-sm text-muted-foreground" title={top.title}>
            {top.title}
          </p>
          {rest.length > 0 ? (
            <ol className="mt-3 space-y-1.5 border-t border-border/60 pt-3">
              {rest.map((row) => (
                <li key={row.id} className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="min-w-0 truncate text-muted-foreground">{row.title}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{value(row)}</span>
                </li>
              ))}
            </ol>
          ) : null}
        </>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Nothing to rank in this window.</p>
      )}
    </div>
  );
}

function RatedList({ title, items }: { title: string; items: CourseAnalyticsRatedCourse[] }) {
  return (
    <Inner>
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">No reviews in this window.</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {items.map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{item.title}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                <span className="font-semibold text-foreground">{stars(item.average)}</span> ★ · {item.count}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Inner>
  );
}

function Terms({ title, terms, reviews }: { title: string; terms: CourseAnalyticsTerm[]; reviews: number }) {
  return (
    <Inner>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Words in {reviews} written {reviews === 1 ? "review" : "reviews"}; a word needs 2 reviews to appear.
      </p>
      {terms.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">Not enough written reviews yet.</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {terms.map((entry) => (
            <li key={entry.term} className="rounded-full border border-border bg-background px-2.5 py-1 text-xs">
              {entry.term} <span className="font-semibold tabular-nums">{entry.count}</span>
            </li>
          ))}
        </ul>
      )}
    </Inner>
  );
}

function TagList({ title, description, tags }: { title: string; description: string; tags: CourseAnalyticsTag[] }) {
  const max = Math.max(1, ...tags.map((tag) => tag.count));
  return (
    <Inner>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      {tags.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">No learner chose a reason of this kind.</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {tags.map((tag) => (
            <li key={tag.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span>{tag.label}</span>
                <span className="font-semibold tabular-nums">{tag.count}</span>
              </div>
              <div className="mt-1">
                <Bar value={tag.count} max={max} label={`${tag.label}: ${tag.count} reviews`} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Inner>
  );
}

const fieldControlClassName = cn(adminSelectClassName, "h-11 w-full min-w-0 rounded-xl");

function FilterField({ icon: Icon, label, children }: { icon: IconComponent; label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2 rounded-2xl border border-border/70 bg-muted/30 p-3">
      <span className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Icon className="size-4 text-primary" aria-hidden />
        {label}
      </span>
      {children}
    </label>
  );
}

export function AdminCourseAnalytics({
  analytics,
  courseOptions,
  selected,
}: {
  analytics: CourseAnalyticsView;
  courseOptions: Array<{ id: string; title: string }>;
  selected: CourseAnalyticsSelected;
}) {
  const { summary, courses, trend, ratings, window, dropouts } = analytics;
  const customRange = Boolean(selected.from && selected.to);

  const href = (next: Partial<CourseAnalyticsSelected>) => {
    const merged = { ...selected, ...next };
    const params = new URLSearchParams();
    if (merged.from && merged.to) {
      params.set("from", merged.from);
      params.set("to", merged.to);
    } else {
      params.set("range", merged.range);
    }
    if (merged.courseId) params.set("courseId", merged.courseId);
    if (merged.category) params.set("category", merged.category);
    params.set("sort", merged.sort);
    return `/admin/course-analytics?${params.toString()}`;
  };

  const ranked = courses.filter((row) => row.enrollments > 0).slice(0, 10);
  const maxReviews = Math.max(1, ...ratings.distribution.map((entry) => entry.count));
  const byEnrollments = [...courses].sort((a, b) => b.enrollments - a.enrollments || a.title.localeCompare(b.title));
  const mostEnrolled = byEnrollments.filter((row) => row.enrollments > 0).slice(0, 4);
  const leastPopular = [...byEnrollments].reverse().slice(0, 4);
  const mostCompleted = [...courses].filter((row) => row.completions > 0).sort((a, b) => b.completions - a.completions).slice(0, 4);
  const highDropout = [...courses]
    .filter((row) => row.dropoutRate !== null && row.dropped + row.stalled > 0)
    .sort((a, b) => (b.dropoutRate ?? 0) - (a.dropoutRate ?? 0))
    .slice(0, 4);

  const headCell = "px-1 py-3 text-center text-xs font-medium leading-tight text-muted-foreground";
  const sortHeader = (key: CourseAnalyticsSort, label: string) => (
    <th scope="col" className={headCell}>
      <Link href={href({ sort: key })} className={cn("hover:text-foreground", selected.sort === key && "text-foreground")}>
        {label}
        {selected.sort === key ? " ↓" : ""}
      </Link>
    </th>
  );

  return (
    <div>
      <AdminPageHeader
        eyebrow="Catalog & sales"
        title="Course analytics"
        description={`How courses perform, how learners move through them, and what they say. ${window.from} to ${window.to} (UTC).`}
      />

      <form
        method="get"
        action="/admin/course-analytics"
        className="mt-4 rounded-3xl border border-border/80 bg-card p-4 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <SlidersHorizontal className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight sm:text-lg">Filter courses</h2>
              <p className="text-xs text-muted-foreground sm:text-sm">Refine the analytics by date, course and category.</p>
            </div>
          </div>
          <Link
            href="/admin/course-analytics"
            className="inline-flex h-9 items-center gap-2 rounded-full bg-muted px-4 text-sm font-medium transition-colors hover:bg-muted/70"
          >
            <RotateCcw className="size-4" aria-hidden />
            Clear all
          </Link>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          <FilterField icon={CalendarClock} label="Range">
            <select name="range" defaultValue={customRange ? "" : selected.range} className={fieldControlClassName}>
              {customRange ? <option value="">Custom dates</option> : null}
              {Object.entries(RANGE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </FilterField>
          <FilterField icon={CalendarDays} label="From">
            <input type="date" name="from" defaultValue={selected.from ?? ""} className={fieldControlClassName} />
          </FilterField>
          <FilterField icon={CalendarDays} label="To">
            <input type="date" name="to" defaultValue={selected.to ?? ""} className={fieldControlClassName} />
          </FilterField>
          <FilterField icon={GraduationCap} label="Course">
            <select name="courseId" defaultValue={selected.courseId ?? ""} className={fieldControlClassName}>
              <option value="">All courses</option>
              {courseOptions.map((course) => (
                <option key={course.id} value={course.id}>{course.title}</option>
              ))}
            </select>
          </FilterField>
          <FilterField icon={LayoutGrid} label="Category">
            <select name="category" defaultValue={selected.category ?? ""} className={fieldControlClassName}>
              <option value="">All categories</option>
              {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </FilterField>
          <FilterField icon={ArrowUpDown} label="Sort table by">
            <select name="sort" defaultValue={selected.sort} className={fieldControlClassName}>
              {Object.entries(SORT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </FilterField>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
          >
            <Filter className="size-4" aria-hidden />
            Apply filters
          </button>
          <Link
            href="/admin/course-analytics"
            className="inline-flex h-11 items-center gap-2 rounded-2xl border border-border bg-card px-5 text-sm font-semibold text-primary transition-colors hover:bg-muted"
          >
            <RotateCcw className="size-4" aria-hidden />
            Reset
          </Link>
          <span className="hidden h-7 w-px bg-border sm:block" aria-hidden />
          <p className="flex items-center gap-2 text-xs text-muted-foreground sm:text-sm">
            <Info className="size-4 shrink-0" aria-hidden />
            Custom dates need both a start and an end, and override the range.
          </p>
        </div>
      </form>

      <Section
        title="Course performance"
        description="Enrollment figures cover learners who enrolled in the window. Study time and reviews are dated in the window."
        icon={BarChart3}
        className="mt-6"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Courses" value={String(summary.totalCourses)} hint={`${summary.publishedCourses} published`} />
          <Stat label="Enrolled learners" value={String(summary.enrolledLearners)} hint={`${summary.enrollments} enrollments`} />
          <Stat label="Completions" value={String(summary.completions)} hint={`${pct(summary.completionRate)} completion rate`} />
          <Stat label="In progress" value={String(summary.inProgress)} hint={`${summary.notStarted} not started`} />
          <Stat label="Average progress" value={pct(summary.averageProgress)} />
          <Stat label="Dropout rate" value={pct(summary.dropoutRate)} hint="Dropped or quiet 14+ days, of started" />
          <Stat label="Active learners" value={String(summary.activeLearners)} hint="With study time in the window" />
          <Stat label="Avg study time" value={duration(summary.averageStudySecondsPerLearner)} hint={`${duration(summary.studySeconds)} in total`} />
        </div>
      </Section>

      {courses.length === 0 ? (
        <div className="mt-6">
          <AdminEmptyState title="No courses match these filters" description="Change the course or category filter, or reset the filters." />
        </div>
      ) : (
        <>
          <Section
            title="Enrollment and engagement trends"
            description={`One point per ${window.bucket === "week" ? "7-day block" : "day"}. Completions are counted when they happened, whenever the learner enrolled.`}
            icon={Activity}
            className="mt-6"
          >
            <div className="grid gap-3 lg:grid-cols-2">
              <TrendPanel
                title="Enrollments and completions"
                description="New confirmed enrollments next to courses finished and dropped."
                points={trend}
                type="lines"
                series={[
                  { name: "Enrollments", pick: (point) => point.enrollments, className: "text-primary" },
                  { name: "Completions", pick: (point) => point.completions, className: "text-emerald-600" },
                  { name: "Dropouts", pick: (point) => point.dropouts, className: "text-destructive" },
                ]}
              />
              <TrendPanel
                title="Active learners"
                description="Distinct learners with study time recorded."
                points={trend}
                type="bars"
                series={[{ name: "Active", pick: (point) => point.activeLearners, className: "text-primary" }]}
              />
              <TrendPanel
                title="Time spent learning"
                description="Minutes of recorded study time."
                points={trend}
                type="bars"
                series={[{ name: "Minutes", pick: (point) => Math.round(point.studySeconds / 60), className: "text-emerald-600" }]}
              />
              <Inner>
                <h3 className="text-sm font-semibold">Why learners dropped</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Enrollments that moved to dropped in this window, from the status history.
                  {dropouts.trackedSince ? ` Recorded since ${dropouts.trackedSince}.` : " Nothing has been recorded yet."}
                </p>
                {dropouts.reasons.length === 0 ? (
                  <p className="mt-3 text-xs text-muted-foreground">No learner dropped in this window.</p>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {dropouts.reasons.map((entry) => (
                      <li key={entry.reason}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span>{entry.label}</span>
                          <span className="font-semibold tabular-nums">{entry.count}</span>
                        </div>
                        <div className="mt-1">
                          <Bar
                            value={entry.count}
                            max={dropouts.total}
                            label={`${entry.label}: ${entry.count} of ${dropouts.total} dropouts`}
                            className="bg-destructive"
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Inner>
            </div>
            {analytics.studyTrackedSince ? (
              <p className="mt-3 text-xs text-muted-foreground">Study time is recorded from {analytics.studyTrackedSince}.</p>
            ) : null}
          </Section>

          <Section
            title="Completion rates"
            description="Top courses by the current sort. Bar length is the share of enrolled learners who finished."
            icon={CircleCheck}
            tone="success"
            className="mt-6"
          >
            {ranked.length === 0 ? (
              <AdminEmptyState title="No enrollments in this window" description="Widen the date range to see completion rates." />
            ) : (
              <ul className="space-y-4">
                {ranked.map((row) => (
                  <li
                    key={row.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7rem]"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <CourseIcon course={row} />
                      <span className="min-w-0 truncate text-sm font-medium" title={row.title}>
                        {row.title}
                      </span>
                    </span>
                    <span className="text-right text-sm sm:order-3">
                      <span className="font-semibold tabular-nums">{pct(row.completionRate)}</span>
                      <span className="ml-2 text-xs tabular-nums text-muted-foreground">
                        {row.completions}/{row.enrollments}
                      </span>
                    </span>
                    <div className="col-span-2 sm:order-2 sm:col-span-1">
                      <Bar
                        value={row.completionRate ?? 0}
                        max={100}
                        label={`${row.title}: ${row.completions} of ${row.enrollments} completed`}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <div className="mt-6">
            <div className="flex items-center gap-3">
              <IconTile icon={Trophy} tone="primary" />
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-tight">Rankings</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">How courses compare in this window.</p>
              </div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <RankCard title="Highest enrollment" icon={Star} tone="primary" rows={mostEnrolled} value={(row) => String(row.enrollments)} />
              <RankCard title="Most completed" icon={CircleCheck} tone="success" rows={mostCompleted} value={(row) => String(row.completions)} />
              <RankCard title="Least popular" icon={Users} tone="warning" rows={leastPopular} value={(row) => String(row.enrollments)} />
              <RankCard title="Highest dropout" icon={TrendingUp} tone="danger" rows={highDropout} value={(row) => pct(row.dropoutRate)} />
            </div>
          </div>

          <Section
            title="Course comparison"
            description="Click a column to sort. Dropout is dropped plus learners quiet for 14 days, of everyone who started."
            icon={Scale}
            className="mt-6"
          >
            {/* Wide screens: one table that always fits the card (no sideways scroll). */}
            <div className="hidden overflow-hidden rounded-xl border border-border/70 lg:block">
              <table className="w-full table-fixed border-collapse text-sm">
                <colgroup>
                  <col className="w-[22%]" />
                </colgroup>
                <thead className="bg-muted/50">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">
                      Course
                    </th>
                    {sortHeader("enrollments", "Enrolled")}
                    {sortHeader("completions", "Completed")}
                    <th scope="col" className={headCell}>In progress</th>
                    {sortHeader("completionRate", "Completion")}
                    <th scope="col" className={headCell}>Avg progress</th>
                    {sortHeader("dropoutRate", "Dropout")}
                    {sortHeader("studyHours", "Study time")}
                    {sortHeader("rating", "Rating")}
                    {sortHeader("reviews", "Reviews")}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {courses.map((row) => (
                    <tr key={row.id} className="transition-colors hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <CourseIcon course={row} />
                          <div className="min-w-0">
                            <Link
                              href={href({ courseId: row.id })}
                              className="block truncate font-medium hover:underline"
                              title={row.title}
                            >
                              {row.title}
                            </Link>
                            <p className="truncate text-xs text-muted-foreground">
                              {CATEGORY_LABELS[row.category] ?? row.category} · {row.status.toLowerCase()}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-1 py-3 text-center tabular-nums">{row.enrollments}</td>
                      <td className="px-1 py-3 text-center tabular-nums">{row.completions}</td>
                      <td className="px-1 py-3 text-center tabular-nums">{row.inProgress}</td>
                      <td className="px-1 py-3">
                        <div className="flex items-center justify-center gap-2">
                          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-primary">
                            {pct(row.completionRate)}
                          </span>
                          <span className="hidden w-12 2xl:block">
                            <Bar value={row.completionRate ?? 0} max={100} label={`${row.title}: ${pct(row.completionRate)} completed`} />
                          </span>
                        </div>
                      </td>
                      <td className="px-1 py-3 text-center tabular-nums">{pct(row.averageProgress)}</td>
                      <td className="px-1 py-3 text-center tabular-nums">{pct(row.dropoutRate)}</td>
                      <td className="px-1 py-3 text-center tabular-nums">{duration(row.studySeconds || null)}</td>
                      <td className="px-1 py-3 text-center tabular-nums">{stars(row.ratingAverage)}</td>
                      <td className="px-1 py-3 text-center tabular-nums">{row.reviewCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Narrow screens: one card per course with the same figures, so nothing scrolls sideways. */}
            <ul className="space-y-3 lg:hidden">
              {courses.map((row) => (
                <li key={row.id} className="rounded-xl border border-border/70 p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <CourseIcon course={row} />
                    <div className="min-w-0">
                      <Link href={href({ courseId: row.id })} className="block truncate text-sm font-medium hover:underline">
                        {row.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {CATEGORY_LABELS[row.category] ?? row.category} · {row.status.toLowerCase()}
                      </p>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-3 text-center">
                    {[
                      ["Enrolled", String(row.enrollments)],
                      ["Completed", String(row.completions)],
                      ["In progress", String(row.inProgress)],
                      ["Completion", pct(row.completionRate)],
                      ["Avg progress", pct(row.averageProgress)],
                      ["Dropout", pct(row.dropoutRate)],
                      ["Study time", duration(row.studySeconds || null)],
                      ["Rating", stars(row.ratingAverage)],
                      ["Reviews", String(row.reviewCount)],
                    ].map(([label, value]) => (
                      <div key={label} className="min-w-0">
                        <dt className="truncate text-xs text-muted-foreground">{label}</dt>
                        <dd className="mt-0.5 text-sm font-semibold tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}

      <div className="mt-6 grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section
          title="Reviews and ratings"
          description="The public 1 to 5 star course reviews, created in the window."
          icon={Star}
          tone="warning"
        >
          {ratings.totalReviews === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center">
              <p className="text-sm font-medium">No reviews in this window</p>
              <p className="mt-1 text-xs text-muted-foreground">Reviews appear here as learners submit them.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Total reviews" value={String(ratings.totalReviews)} />
                <Stat label="Average rating" value={stars(ratings.average)} hint="out of 5" />
                <Stat label="With written text" value={String(ratings.writtenReviews)} />
              </div>
              <Inner>
                <h3 className="text-sm font-semibold">Rating distribution</h3>
                <ul className="mt-3 space-y-2">
                  {ratings.distribution.map((entry) => (
                    <li key={entry.stars} className="flex items-center gap-3 text-sm">
                      <span className="w-8 shrink-0 tabular-nums">{entry.stars} ★</span>
                      <Bar value={entry.count} max={maxReviews} label={`${entry.stars} stars: ${entry.count} reviews`} />
                      <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">{entry.count}</span>
                    </li>
                  ))}
                </ul>
              </Inner>
              <div className="grid gap-3 md:grid-cols-2">
                <TagList
                  title="Reasons learners liked"
                  description={`Tapped on ${ratings.taggedReviews} of ${ratings.totalReviews} reviews in this window.`}
                  tags={ratings.positiveTags}
                />
                <TagList
                  title="Reasons learners struggled"
                  description="Exact counts, not guessed from the text."
                  tags={ratings.negativeTags}
                />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <Terms title="Words in 4–5 star reviews" terms={ratings.positiveTerms} reviews={ratings.positiveReviewCount} />
                <Terms title="Words in 1–2 star reviews" terms={ratings.negativeTerms} reviews={ratings.negativeReviewCount} />
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <RatedList title="Highest rated" items={ratings.highestRated} />
                <RatedList title="Lowest rated" items={ratings.lowestRated} />
                <RatedList title="Most reviews" items={ratings.mostReviewed} />
              </div>
            </div>
          )}
        </Section>

        <Section title="Data not tracked yet" description="These are left out rather than estimated." icon={FileText}>
          {analytics.missingTracking.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              No gaps for this window. Everything shown here is recorded.
            </p>
          ) : (
            <ul className="space-y-3">
              {analytics.missingTracking.map((item) => (
                <li key={item.key} className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
                  <p className="font-semibold">{item.metric}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.reason}</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground">To track it:</span> {item.requirement}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
