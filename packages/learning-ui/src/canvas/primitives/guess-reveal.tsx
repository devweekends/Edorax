"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, Minus, Plus, TriangleAlert } from "lucide-react";
import { cn } from "../../lib/utils";
import { BeatButton, BeatFrame } from "./beat-frame";
import { useReducedMotion } from "./beat-parts";
import { DotGrid, VerdictBanner } from "./svg-parts";
import { ACCENT_CONTROL, FOCUS_RING, LABEL_HALO, NEUTRAL, TONES, type Tone } from "./tones";
import {
  formatValue,
  gapSentence,
  guessTally,
  isGuessDone,
  linePosition,
  lockGuess,
  nextQuestion,
  setGuess,
  startGuess,
  stepDecimals,
  stepGuess,
  type GuessRevealData,
  type GuessState,
} from "../models/guess-reveal";

// Guess a number, then reveal it. The slider starts at the lowest value, so
// the learner has to move it. After "Lock my guess" the number line shows the
// guess and the real answer side by side, the gap in words, and why. Close
// (within the tolerance) is green; a far guess is amber, never red. With
// several questions, a tally closes the round.

const W = 420;
const H = 196;
const X0 = 36;
const X1 = W - 36;
const LINE_Y = 122;
const LABEL_MIN_X = 58;
const LABEL_MAX_X = W - 58;

const xAt = (t: number) => X0 + t * (X1 - X0);
const labelX = (x: number) => Math.max(LABEL_MIN_X, Math.min(LABEL_MAX_X, x));

export function GuessReveal({ title, limits, questions }: GuessRevealData) {
  const [state, setState] = useState<GuessState>(() => startGuess(questions));
  const [nudge, setNudge] = useState(false);
  const reduced = useReducedMotion();
  const controls = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const pressed = useRef(false);

  // After Lock, Next or Again the pressed button changes; keep focus on the next useful control.
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    if (!state.locked && !isGuessDone(state, questions)) slider.current?.focus();
    else controls.current?.querySelector("button")?.focus();
  }, [state, questions]);

  const total = questions.length;
  const multi = total > 1;
  const done = isGuessDone(state, questions);
  const q = done ? null : questions[state.index];
  const d = q ? Math.max(stepDecimals(q.step), stepDecimals(q.min)) : 0;
  const fmt = (v: number) => (q ? formatValue(v, q.unit, d) : String(v));
  const close = state.locked && state.results.length > 0 ? state.results[state.results.length - 1].close : false;
  const tone: Tone = close ? "good" : "warn";

  const move = (value: number) => {
    setNudge(false);
    setState((s) => setGuess(s, questions, value));
  };
  const lock = () => {
    if (!state.moved) {
      setNudge(true);
      return;
    }
    pressed.current = true;
    setState(lockGuess(state, questions));
  };
  const act = (next: GuessState) => {
    pressed.current = true;
    setNudge(false);
    setState(next);
  };

  let live: string;
  if (done) live = `All done. ${guessTally(state)} of ${total} guesses were close.`;
  else if (q && state.locked) live = `${gapSentence(state.guess, q)} ${q.explanation}${q.source ? ` Source: ${q.source}.` : ""}`;
  else if (nudge && q) live = `Move the slider first. It starts at the lowest value, ${fmt(q.min)}.`;
  else live = q && state.moved ? `Your guess: ${fmt(state.guess)}` : "";

  const anim = reduced ? "" : "transition-transform duration-200 ease-out";

  let picture = null;
  if (q) {
    const gx = xAt(linePosition(state.guess, q));
    const ax = xAt(linePosition(q.answer, q));
    const lo = xAt(linePosition(q.answer - q.tolerance, q));
    const hi = xAt(linePosition(q.answer + q.tolerance, q));
    const banner = state.locked ? { text: close ? "Close" : "Not quite", tone } : { text: state.moved ? "Lock it when you are ready" : "Move the slider to guess", tone: "accent" as Tone };
    const ticks = [0, 0.25, 0.5, 0.75, 1];
    picture = (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={state.locked ? gapSentence(state.guess, q) : `Number line from ${fmt(q.min)} to ${fmt(q.max)}. Your guess: ${fmt(state.guess)}.`}
        className="block h-auto w-full select-none"
      >
        <DotGrid width={W} height={H} />
        <VerdictBanner width={W} text={banner.text} tone={banner.tone} />

        {!state.locked ? (
          <text x={W / 2} y={78} textAnchor="middle" className={cn(state.moved ? TONES.accent.text : NEUTRAL.mutedText, "text-[30px] font-bold tabular-nums")}>
            {fmt(state.guess)}
          </text>
        ) : null}

        {/* The tolerance band around the real answer. */}
        {state.locked && q.tolerance > 0 ? (
          <rect x={lo} y={LINE_Y - 9} width={Math.max(2, hi - lo)} height={18} rx={9} className={cn(TONES.good.softFill, TONES.good.stroke)} strokeWidth={1} strokeDasharray="3 3" />
        ) : null}

        <line x1={X0} y1={LINE_Y} x2={X1} y2={LINE_Y} strokeWidth={4} strokeLinecap="round" className={NEUTRAL.line} />
        {ticks.map((t) => (
          <line key={t} x1={xAt(t)} y1={LINE_Y - 6} x2={xAt(t)} y2={LINE_Y + 6} strokeWidth={1.5} className={NEUTRAL.faintStroke} />
        ))}
        <text x={X0} y={LINE_Y + 24} textAnchor="middle" className={cn(NEUTRAL.mutedText, "text-[12px] font-medium tabular-nums")}>{fmt(q.min)}</text>
        <text x={X1} y={LINE_Y + 24} textAnchor="middle" className={cn(NEUTRAL.mutedText, "text-[12px] font-medium tabular-nums")}>{fmt(q.max)}</text>

        {/* The gap between the guess and the answer. */}
        {state.locked ? <line x1={gx} y1={LINE_Y} x2={ax} y2={LINE_Y} strokeWidth={5} strokeLinecap="round" className={TONES[tone].stroke} /> : null}

        {/* The guess: a marker above the line. */}
        <g className={anim} style={{ transform: `translateX(${gx}px)` }}>
          <path d={`M -8 ${LINE_Y - 20} L 8 ${LINE_Y - 20} L 0 ${LINE_Y - 7} Z`} className={state.locked ? TONES[tone].solidFill : TONES.accent.solidFill} />
          <circle cx={0} cy={LINE_Y} r={5} className={cn(NEUTRAL.surface, state.locked ? TONES[tone].stroke : TONES.accent.stroke)} strokeWidth={3} />
        </g>
        {state.locked ? (
          <text x={labelX(gx)} y={LINE_Y - 28} textAnchor="middle" className={cn(TONES[tone].text, LABEL_HALO, "text-[14px] font-bold tabular-nums")}>
            {`You: ${fmt(state.guess)}`}
          </text>
        ) : null}

        {/* The real answer: a marker below the line, after the lock. */}
        {state.locked ? (
          <>
            <path d={`M -8 ${LINE_Y + 20} L 8 ${LINE_Y + 20} L 0 ${LINE_Y + 7} Z`} transform={`translate(${ax} 0)`} className={NEUTRAL.doneFill} />
            <rect x={ax - 1.5} y={LINE_Y - 8} width={3} height={16} className="fill-foreground" />
            <text x={labelX(ax)} y={LINE_Y + 46} textAnchor="middle" className={cn(NEUTRAL.text, LABEL_HALO, "text-[14px] font-bold tabular-nums")}>
              {`Real: ${formatValue(q.answer, q.unit, Math.max(d, stepDecimals(q.answer)))}`}
            </text>
            {q.tolerance > 0 ? (
              <text x={W / 2} y={H - 8} textAnchor="middle" className={cn(NEUTRAL.mutedText, "text-[12px] font-medium")}>
                {`Dashed band: within ${formatValue(q.tolerance, q.unit, Math.max(d, stepDecimals(q.tolerance)))} counts as close`}
              </text>
            ) : null}
          </>
        ) : null}
      </svg>
    );
  }

  return (
    <BeatFrame
      label={title}
      limits={limits}
      hint={done ? "Again starts from the first question." : state.locked ? undefined : nudge ? "Move the slider first. It starts at the lowest value." : "Move the slider or use - and +, then lock your guess."}
      controls={
        <div ref={controls} className="contents">
          {done ? (
            <BeatButton onClick={() => act(startGuess(questions))}>Again</BeatButton>
          ) : !state.locked ? (
            <BeatButton onClick={lock}>Lock my guess</BeatButton>
          ) : multi && state.index < total - 1 ? (
            <BeatButton onClick={() => act(nextQuestion(state, questions))}>Next question</BeatButton>
          ) : multi ? (
            <BeatButton onClick={() => act(nextQuestion(state, questions))}>See the tally</BeatButton>
          ) : (
            <BeatButton onClick={() => act(startGuess(questions))}>Again</BeatButton>
          )}
        </div>
      }
    >
      <div className="space-y-3 p-1 text-foreground sm:p-2">
        {done ? (
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">All done</p>
            <p className={cn("text-xl font-bold", guessTally(state) === total && "text-emerald-700 dark:text-emerald-300")}>{`${guessTally(state)} of ${total} guesses were close`}</p>
            <ul className="space-y-2">
              {questions.map((item, i) => {
                const r = state.results[i];
                if (!r) return null;
                const Icon = r.close ? CircleCheck : TriangleAlert;
                const dd = Math.max(stepDecimals(item.step), stepDecimals(item.min), stepDecimals(item.answer));
                return (
                  <li key={i} className="flex gap-2 text-sm leading-snug">
                    <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", r.close ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")} />
                    <span>
                      <span className="font-semibold">{item.question}</span>
                      {` You said ${formatValue(r.guess, item.unit, dd)}. Real: ${formatValue(item.answer, item.unit, dd)}.`}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="text-sm text-muted-foreground">Now you know the real numbers. That is the point of guessing first.</p>
          </div>
        ) : q ? (
          <>
            <div>
              {multi ? <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{`Question ${state.index + 1} of ${total}`}</p> : null}
              {q.context ? <p className="mb-1 text-sm text-muted-foreground">{q.context}</p> : null}
              <p data-read-aloud-prompt="true" className="text-base font-bold leading-snug sm:text-lg">{q.question}</p>
            </div>
            {picture}
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={`Down ${formatValue(q.step, q.unit, d)}`}
                disabled={state.locked}
                onClick={() => move(stepGuess(state.guess, q, -1))}
                className={cn("grid size-11 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground hover:bg-muted disabled:opacity-40", FOCUS_RING)}
              >
                <Minus aria-hidden className="size-5" />
              </button>
              <input
                ref={slider}
                type="range"
                min={q.min}
                max={q.max}
                step={q.step}
                value={state.guess}
                disabled={state.locked}
                aria-label="Your guess"
                aria-valuetext={fmt(state.guess)}
                onChange={(e) => move(Number(e.target.value))}
                className={cn("h-11 w-0 min-w-0 flex-1 cursor-pointer disabled:cursor-default disabled:opacity-60", ACCENT_CONTROL, FOCUS_RING)}
              />
              <button
                type="button"
                aria-label={`Up ${formatValue(q.step, q.unit, d)}`}
                disabled={state.locked}
                onClick={() => move(stepGuess(state.guess, q, 1))}
                className={cn("grid size-11 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground hover:bg-muted disabled:opacity-40", FOCUS_RING)}
              >
                <Plus aria-hidden className="size-5" />
              </button>
            </div>
            {state.locked ? (
              <div className={cn("rounded-xl border-2 p-3", close ? "border-emerald-600 bg-emerald-50 dark:border-emerald-400 dark:bg-emerald-500/15" : "border-amber-600 bg-amber-50 dark:border-amber-400 dark:bg-amber-500/15")}>
                <p className={cn("flex items-start gap-2 font-bold leading-snug", close ? "text-emerald-800 dark:text-emerald-200" : "text-amber-900 dark:text-amber-100")}>
                  {close ? <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" /> : <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />}
                  <span>{gapSentence(state.guess, q)}</span>
                </p>
                <p className="mt-2 text-sm leading-relaxed">{q.explanation}</p>
                {q.source ? <p className="mt-2 text-xs text-muted-foreground">{`Source: ${q.source}`}</p> : null}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      <p className="sr-only" aria-live="polite">{live}</p>
    </BeatFrame>
  );
}
