import { cn } from "@/lib/utils";
import { WEEKDAYS, type Day } from "@/components/admin/ai-quality/format";

// Dependency-free charts for the AI answer quality dashboard. Each one carries a text summary for screen
// readers and shows titles on hover, and none of them invents a value: a day with no feedback has no
// satisfaction point, and an empty range draws an empty chart with a message instead of a flat line.

const W = 720;
const H = 160;

function dateLabels(days: Day[]): Array<{ x: number; text: string }> {
  if (days.length === 0) return [];
  const step = (W - 8) / days.length;
  const picks = days.length === 1 ? [0] : [0, Math.floor((days.length - 1) / 2), days.length - 1];
  return [...new Set(picks)].map((index) => ({ x: 4 + step * index + step / 2, text: days[index]!.date.slice(5) }));
}

/** Questions per day, split by what learners said about the answer. */
export function QuestionsTrendChart({ days }: { days: Day[] }) {
  const max = Math.max(1, ...days.map((day) => day.questions));
  const step = (W - 8) / Math.max(1, days.length);
  const barWidth = Math.max(1, step * 0.72);
  const total = days.reduce((sum, day) => sum + day.questions, 0);

  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H + 22}`}
        role="img"
        aria-label={`Questions per day over ${days.length} days, ${total} in total. Colours show helpful, not helpful and not rated answers.`}
        className="h-auto w-full"
      >
        <line x1="0" x2={W} y1={H} y2={H} className="stroke-border" />
        {days.map((day, index) => {
          const x = 4 + step * index + (step - barWidth) / 2;
          const none = Math.max(0, day.questions - day.helpful - day.notHelpful);
          const parts = [
            { value: day.helpful, className: "fill-emerald-500" },
            { value: day.notHelpful, className: "fill-destructive" },
            { value: none, className: "fill-muted-foreground/35" },
          ];
          let y = H;
          return (
            <g key={day.date}>
              <title>{`${day.date}: ${day.questions} questions (${day.helpful} helpful, ${day.notHelpful} not helpful, ${none} not rated)`}</title>
              {parts.map((part, partIndex) => {
                if (part.value <= 0) return null;
                const height = (part.value / max) * (H - 8);
                y -= height;
                return <rect key={partIndex} x={x} y={y} width={barWidth} height={height} className={part.className} />;
              })}
            </g>
          );
        })}
        {dateLabels(days).map((label) => (
          <text key={label.x} x={label.x} y={H + 16} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {label.text}
          </text>
        ))}
      </svg>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Legend className="bg-emerald-500" label="Helpful" />
        <Legend className="bg-destructive" label="Not helpful" />
        <Legend className="bg-muted-foreground/35" label="Not rated" />
        <span className="tabular-nums">Peak day: {max} {max === 1 ? "question" : "questions"}</span>
      </figcaption>
      {total === 0 ? <p className="mt-2 text-sm text-muted-foreground">No questions were asked in this range.</p> : null}
    </figure>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2.5 rounded-sm", className)} />
      {label}
    </span>
  );
}

/** Share of rated answers that were helpful, per day. Days nobody rated have no point rather than a zero. */
export function SatisfactionTrendChart({ days }: { days: Day[] }) {
  const rated = days.filter((day) => day.helpful + day.notHelpful > 0);
  const step = (W - 8) / Math.max(1, days.length);
  const points = days.flatMap((day, index) => {
    const n = day.helpful + day.notHelpful;
    if (n === 0) return [];
    const pct = (day.helpful / n) * 100;
    return [{ x: 4 + step * index + step / 2, y: H - (pct / 100) * (H - 8), pct, n, date: day.date }];
  });

  if (rated.length === 0) {
    return <p className="text-sm text-muted-foreground">No answers were rated in this range, so there is no satisfaction trend to show yet.</p>;
  }
  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H + 22}`}
        role="img"
        aria-label={`Helpful share of rated answers on ${rated.length} days that had feedback`}
        className="h-auto w-full"
      >
        <line x1="0" x2={W} y1={H} y2={H} className="stroke-border" />
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="stroke-border" strokeDasharray="4 4" />
        <text x="0" y="12" className="fill-muted-foreground text-[11px]">100%</text>
        <text x="0" y={H / 2 - 4} className="fill-muted-foreground text-[11px]">50%</text>
        {points.length > 1 ? (
          <polyline fill="none" className="stroke-emerald-500" strokeWidth="2" points={points.map((point) => `${point.x},${point.y}`).join(" ")} />
        ) : null}
        {points.map((point) => (
          <g key={point.date}>
            <title>{`${point.date}: ${Math.round(point.pct)}% helpful of ${point.n} rated`}</title>
            <circle cx={point.x} cy={point.y} r={Math.min(8, 3 + point.n / 2)} className="fill-emerald-500" />
          </g>
        ))}
        {dateLabels(days).map((label) => (
          <text key={label.x} x={label.x} y={H + 16} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {label.text}
          </text>
        ))}
      </svg>
      <figcaption className="mt-2 text-xs text-muted-foreground">Larger dots mean more rated answers that day. Days with no ratings have no dot.</figcaption>
    </figure>
  );
}

export type BarItem = { key: string; label: string; count: number; hint?: string };

/** Horizontal bars, widest first by the caller. Shows the count and the share of the total. */
export function BarList({ items, empty = "Nothing to show in this range.", tone = "bg-primary" }: { items: BarItem[]; empty?: string; tone?: string }) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const max = Math.max(1, ...items.map((item) => item.count));
  if (items.length === 0 || total === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate" title={item.hint}>{item.label}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {item.count.toLocaleString()} · {Math.round((item.count / total) * 100)}%
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.max(2, (item.count / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Questions by hour of day (UTC) or by weekday as a row of vertical bars. */
export function ClockBars({ values, kind }: { values: number[]; kind: "hour" | "weekday" }) {
  const max = Math.max(1, ...values);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total === 0) return <p className="text-sm text-muted-foreground">No questions in this range.</p>;
  const busiest = values.indexOf(Math.max(...values));
  const name = (index: number) => (kind === "hour" ? `${String(index).padStart(2, "0")}:00` : WEEKDAYS[index]!);
  return (
    <div>
      <div className="flex h-28 items-end gap-0.5" role="img" aria-label={`Questions by ${kind === "hour" ? "hour of day" : "weekday"}. Busiest: ${name(busiest)} with ${values[busiest]} questions.`}>
        {values.map((value, index) => (
          <div key={index} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${name(index)}: ${value} questions`}>
            <div className={cn("rounded-t-sm", index === busiest ? "bg-primary" : "bg-primary/45")} style={{ height: `${value === 0 ? 0 : Math.max(4, (value / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-0.5 text-[10px] text-muted-foreground" aria-hidden>
        {values.map((_, index) => (
          <span key={index} className="min-w-0 flex-1 text-center">
            {kind === "weekday" ? WEEKDAYS[index] : index % 6 === 0 ? index : ""}
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Busiest {kind === "hour" ? "hour" : "day"}: {name(busiest)} (UTC), {values[busiest]!.toLocaleString()} questions.</p>
    </div>
  );
}
