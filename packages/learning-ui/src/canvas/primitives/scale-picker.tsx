"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import { cn } from "../../lib/utils";
import { BeatButton, BeatFrame } from "./beat-frame";
import { useReducedMotion } from "./beat-parts";
import { FOCUS_RING } from "./tones";
import {
  bestLabels,
  bestZone,
  choosePoint,
  explorePoint,
  fitsSituation,
  isScaleDone,
  nextSituation,
  parseMarks,
  plainText,
  scaleTally,
  startScale,
  towardEnd,
  type ScaleMood,
  type ScalePickerData,
  type ScaleState,
} from "../models/scale-picker";

// A guided scale: a row of points between two ends. The learner taps a point
// and reads an example at that level and what likely happens. For each
// situation they choose the point that fits; the scale then shades the best
// zone and tags "Your pick" and "Best". A pick that does not fit is amber,
// never red, and says which way to move. A tally closes the round.

/** Highlight for marked words. Each kind has its own underline style, so colour is not the only signal. */
const MARK_CLASS: Record<ScaleMood, string> = {
  good: "bg-emerald-100 decoration-emerald-600 decoration-solid dark:bg-emerald-500/20 dark:decoration-emerald-400",
  weak: "bg-amber-100 decoration-amber-600 decoration-dashed dark:bg-amber-500/20 dark:decoration-amber-400",
  bad: "bg-red-100 decoration-red-600 decoration-wavy dark:bg-red-500/20 dark:decoration-red-400",
};
const MARK_BASE = "rounded-sm px-0.5 text-inherit underline decoration-2 underline-offset-4";

const MOOD = {
  good: { Icon: CircleCheck, word: "Works well", icon: "text-emerald-700 dark:text-emerald-300" },
  weak: { Icon: TriangleAlert, word: "Weak", icon: "text-amber-700 dark:text-amber-300" },
  bad: { Icon: CircleX, word: "Poor", icon: "text-red-700 dark:text-red-300" },
} as const;

const DEFAULT_KEYS: Record<ScaleMood, string> = { good: "Works", weak: "Weak", bad: "Poor" };

function Marked({ text }: { text: string }) {
  return (
    <>
      {parseMarks(text).map((seg, i) =>
        seg.mark ? (
          <mark key={i} className={cn(MARK_BASE, MARK_CLASS[seg.mark])}>
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </>
  );
}

export function ScalePicker({ title, limits, ends, frame, code, keys, note, points, situations }: ScalePickerData) {
  const [state, setState] = useState<ScaleState>(startScale);
  const reduced = useReducedMotion();
  const pointRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const controls = useRef<HTMLDivElement>(null);
  const moved = useRef<"point" | "control" | null>(null);

  // After a button press the pressed button may go away; keep focus on the next action.
  useEffect(() => {
    if (moved.current === "control") controls.current?.querySelector("button")?.focus();
    else if (moved.current === "point") pointRefs.current[state.point]?.focus();
    moved.current = null;
  }, [state]);

  const n = points.length;
  const total = situations.length;
  const done = isScaleDone(state, situations);
  const sit = done ? null : situations[state.situation];
  const chosen = state.chosen;
  const point = points[state.point];
  const fits = sit !== null && chosen !== null && fitsSituation(sit, chosen);
  const legend = keys ? (["good", "weak", "bad"] as const).filter((k) => keys[k]) : [];
  const usedMarks = new Set(points.flatMap((p) => parseMarks(p.text).map((s) => s.mark).filter(Boolean)));

  const look = (i: number) => {
    moved.current = "point";
    setState((s) => explorePoint(s, i, n));
  };
  const act = (next: ScaleState) => {
    moved.current = "control";
    setState(next);
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const keyMap: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (e.key in keyMap) {
      e.preventDefault();
      look(state.point + keyMap[e.key]);
    } else if (e.key === "Home") {
      e.preventDefault();
      look(0);
    } else if (e.key === "End") {
      e.preventDefault();
      look(n - 1);
    }
  };

  const tally = scaleTally(state, situations);
  let live: string;
  if (done) live = `All situations done. ${tally} of ${total} picks fit on the first try.`;
  else if (sit && chosen !== null) {
    const toward = towardEnd(sit, chosen, ends);
    live = fits
      ? `You chose ${points[chosen].label}. Good fit. ${sit.why}`
      : `You chose ${points[chosen].label}. Not quite.${toward ? ` Move toward ${toward}.` : ""} Best: ${bestLabels(sit, points)}. ${sit.why}`;
  } else live = `${point.label}: ${plainText(point.text)} What happens: ${point.result}`;

  const zone = sit && chosen !== null ? bestZone(sit) : null;
  const mood = MOOD[point.mood];
  const moodWord = keys?.[point.mood] ?? mood.word;

  return (
    <BeatFrame
      label={title}
      limits={limits}
      hint={done ? "Again starts from the first situation." : chosen === null ? "Tap each point and read what happens. Then choose." : undefined}
      controls={
        <div ref={controls} className="contents">
          {done ? (
            <BeatButton onClick={() => act(startScale())}>Again</BeatButton>
          ) : chosen === null ? (
            <BeatButton onClick={() => act(choosePoint(state, situations))}>{`Choose "${point.label}"`}</BeatButton>
          ) : (
            <BeatButton onClick={() => act(nextSituation(state, situations))}>{state.situation === total - 1 ? "See the tally" : "Next situation"}</BeatButton>
          )}
        </div>
      }
    >
      <div className="space-y-4 p-1 text-foreground sm:p-2">
        {done ? (
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">All situations done</p>
            <p className={cn("text-xl font-bold", tally === total && "text-emerald-700 dark:text-emerald-300")}>{`${tally} of ${total} picks fit on the first try`}</p>
            <ul className="space-y-2">
              {situations.map((s, i) => {
                const pick = state.picks[i];
                const ok = fitsSituation(s, pick);
                const Icon = ok ? CircleCheck : TriangleAlert;
                return (
                  <li key={i} className="flex gap-2 text-sm leading-snug">
                    <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", ok ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")} />
                    <span>
                      <span className="font-semibold">{s.label ?? `Situation ${i + 1}`}: </span>
                      {ok ? `you chose ${points[pick]?.label}, a good fit.` : `you chose ${points[pick]?.label}. Best: ${bestLabels(s, points)}.`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <>
            {sit ? (
              <div>
                <p className="mb-1 flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>{`Situation ${state.situation + 1} of ${total}`}</span>
                  {sit.label ? <span className="rounded-full bg-blue-50 px-2 py-0.5 normal-case tracking-normal text-blue-800 dark:bg-blue-500/15 dark:text-blue-200">{sit.label}</span> : null}
                </p>
                <p data-read-aloud-prompt="true" className="text-base font-bold leading-snug sm:text-lg">{sit.prompt}</p>
              </div>
            ) : null}

            {/* The scale: one radio per point, on a line between the two ends. */}
            <div>
              <div className="relative">
                <div aria-hidden className="absolute top-[22px] h-1 rounded-full bg-border" style={{ left: `${50 / n}%`, right: `${50 / n}%` }} />
                {zone ? (
                  <div
                    aria-hidden
                    className="absolute top-1 h-[40px] rounded-full border-2 border-dashed border-emerald-600 bg-emerald-50 dark:border-emerald-400 dark:bg-emerald-500/15"
                    style={{ left: `${(zone.lo / n) * 100}%`, width: `${((zone.hi - zone.lo + 1) / n) * 100}%` }}
                  />
                ) : null}
                <div role="radiogroup" aria-label={`Scale from ${ends[0]} to ${ends[1]}`} className="relative grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
                  {points.map((p, i) => {
                    const on = i === state.point;
                    const tag = chosen === null || !sit ? null : i === chosen ? "Your pick" : sit.best.includes(i) ? "Best" : null;
                    return (
                      <button
                        key={i}
                        ref={(el) => {
                          pointRefs.current[i] = el;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={`${p.label}${tag ? `, ${tag}` : ""}`}
                        tabIndex={on ? 0 : -1}
                        onClick={() => look(i)}
                        onKeyDown={onKey}
                        className={cn("group flex min-h-11 min-w-0 flex-col items-center gap-1.5 rounded-xl px-0.5 pt-1.5 text-center", FOCUS_RING)}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "grid size-8 place-items-center rounded-full border-[3px] bg-card",
                            !reduced && "transition-transform duration-150",
                            on ? "scale-110 border-blue-600 bg-blue-600 ring-4 ring-blue-600/20 dark:border-blue-400 dark:bg-blue-400 dark:ring-blue-400/25" : "border-border group-hover:border-muted-foreground"
                          )}
                        />
                        <span className={cn("break-words text-[13px] leading-tight sm:text-sm", on ? "font-bold text-foreground" : "font-medium text-muted-foreground")}>{p.label}</span>
                        <span
                          aria-hidden
                          className={cn(
                            "min-h-5 rounded px-1.5 text-[11px] font-bold uppercase leading-5",
                            tag === "Your pick" && "bg-foreground text-background",
                            tag === "Best" && "bg-emerald-700 text-white dark:bg-emerald-400 dark:text-emerald-950",
                            !tag && "invisible"
                          )}
                        >
                          {tag ?? "."}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="mt-1 flex justify-between gap-3 px-1 text-xs font-medium text-muted-foreground">
                <span>{`← ${ends[0]}`}</span>
                <span className="text-right">{`${ends[1]} →`}</span>
              </div>
            </div>

            {/* The example at the point being looked at, and what happens. */}
            <div className="overflow-hidden rounded-xl border border-border">
              <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2 text-sm">
                <span className="text-muted-foreground">{frame ?? "Example"}</span>
                <span className="font-bold">{point.label}</span>
              </div>
              <div className={cn("min-h-20 whitespace-pre-line px-3 py-3 text-[15px] leading-relaxed", code && "overflow-x-auto whitespace-pre bg-muted font-mono text-[13.5px]")}>
                <Marked text={point.text} />
              </div>
              <div className="flex items-start gap-2.5 border-t border-border bg-muted/50 px-3 py-2.5 text-sm">
                <mood.Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", mood.icon)} />
                <p>
                  <span className="font-semibold">{`What happens (${moodWord}): `}</span>
                  {point.result}
                </p>
              </div>
            </div>

            {legend.length > 0 || usedMarks.size > 0 ? (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {(["good", "weak", "bad"] as const)
                  .filter((k) => keys?.[k] || (!keys && usedMarks.has(k)))
                  .map((k) => (
                    <span key={k} className="inline-flex items-center gap-1.5">
                      <mark className={cn(MARK_BASE, MARK_CLASS[k], "px-1.5")}>{"Aa"}</mark>
                      {keys?.[k] ?? DEFAULT_KEYS[k]}
                    </span>
                  ))}
              </div>
            ) : null}

            {sit && chosen !== null ? (
              <div className={cn("rounded-xl border-2 p-3", fits ? "border-emerald-600 bg-emerald-50 dark:border-emerald-400 dark:bg-emerald-500/15" : "border-amber-600 bg-amber-50 dark:border-amber-400 dark:bg-amber-500/15")}>
                <p className={cn("flex items-center gap-2 font-bold", fits ? "text-emerald-800 dark:text-emerald-200" : "text-amber-900 dark:text-amber-100")}>
                  {fits ? <CircleCheck aria-hidden className="size-5 shrink-0" /> : <TriangleAlert aria-hidden className="size-5 shrink-0" />}
                  {fits
                    ? "Good fit"
                    : (() => {
                        const toward = towardEnd(sit, chosen, ends);
                        return toward ? `Not quite. Move toward "${toward}"` : "Not quite";
                      })()}
                </p>
                <p className="mt-1 text-sm leading-relaxed">{sit.why}</p>
                {!fits ? <p className="mt-1 text-sm leading-relaxed">{`The dashed zone shows the best ${sit.best.length > 1 ? "choices" : "choice"}: ${bestLabels(sit, points)}.`}</p> : null}
              </div>
            ) : null}
          </>
        )}
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
      <p className="sr-only" aria-live="polite">{live}</p>
    </BeatFrame>
  );
}
