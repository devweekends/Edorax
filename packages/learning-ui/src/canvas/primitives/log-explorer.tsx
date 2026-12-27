"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "../../lib/utils";
import { BeatButton, BeatFrame } from "./beat-frame";
import { FOCUS_RING } from "./tones";
import {
  LEVEL_TEXT,
  filterLines,
  gradePicks,
  highlightPieces,
  levelCounts,
  logSources,
  openFilter,
  presentLevels,
  toggleLevel,
  togglePick,
  type LogExplorerData,
  type LogFilter,
  type LogLevel,
  type LogLine,
} from "../models/log-explorer";

// A log file to investigate. Level chips (with counts), a search box and a
// source filter narrow the lines; the learner taps the line or lines that
// answer the question, then checks. Right picks are green with a label, wrong
// picks amber with a label, never red: red is only the ERROR level name.
// Long lines scroll sideways inside the log pane, never the page.

/** Level name colour in the log pane. The name is always shown as text too. */
const LEVEL_CLASS: Record<LogLevel, string> = {
  error: "text-red-700 dark:text-red-300",
  warn: "text-amber-800 dark:text-amber-300",
  info: "text-sky-700 dark:text-sky-300",
  debug: "text-[var(--code-lang-fg)]",
};

type Mark = { label: string; tone: "accent" | "good" | "warn" };

const MARK_CLASS: Record<Mark["tone"], string> = {
  accent: "bg-blue-50 text-blue-800 ring-blue-200/80 dark:bg-blue-500/15 dark:text-blue-200 dark:ring-blue-400/25",
  good: "bg-emerald-50 text-emerald-800 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-200 dark:ring-emerald-400/25",
  warn: "bg-amber-50 text-amber-900 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-100 dark:ring-amber-400/25",
};

const ROW_TONE: Record<Mark["tone"], string> = {
  accent: "bg-blue-500/10 shadow-[inset_3px_0_0] shadow-blue-600 dark:shadow-blue-400",
  good: "bg-emerald-500/10 shadow-[inset_3px_0_0] shadow-emerald-600 dark:shadow-emerald-400",
  warn: "bg-amber-500/10 shadow-[inset_3px_0_0] shadow-amber-600 dark:shadow-amber-400",
};

type Phase = "pick" | "checked" | "revealed";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function LogExplorer({ title, limits, lines, question, hint }: LogExplorerData) {
  const [filter, setFilter] = useState<LogFilter>(openFilter);
  const [picks, setPicks] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>("pick");
  const [live, setLive] = useState("");
  const controls = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const searchId = useId();
  const sourceId = useId();

  const answer = question.answer;
  const max = answer.length;
  const counts = useMemo(() => levelCounts(lines), [lines]);
  const levels = useMemo(() => presentLevels(lines), [lines]);
  const sources = useMemo(() => logSources(lines), [lines]);
  const shown = filterLines(lines, filter);
  const grade = gradePicks(picks, answer);
  const byId = (id: string) => lines.find((l) => l.id === id);
  const at = (id: string) => {
    const line = byId(id);
    return line ? `${line.time} ${LEVEL_TEXT[line.level]} ${line.source}` : id;
  };

  // After a control is pressed the pressed button may go away; keep focus on the next action.
  useEffect(() => {
    if (touched.current) controls.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    touched.current = false;
  }, [phase]);

  const changeFilter = (next: LogFilter) => {
    setFilter(next);
    const n = filterLines(lines, next).length;
    setLive(`Showing ${n} of ${lines.length} lines.`);
  };

  const pick = (line: LogLine) => {
    if (phase !== "pick") return;
    const next = togglePick(picks, line.id, max);
    setPicks(next);
    setLive(next.includes(line.id) ? `Picked the line at ${line.time}. ${plural(next.length, "line")} picked.` : `Unpicked the line at ${line.time}.`);
  };

  const check = () => {
    touched.current = true;
    setPhase("checked");
    if (grade.allRight) setLive(`Right. ${question.why}`);
    else
      setLive(
        `Not quite. ${grade.right.length} of ${max} right.${grade.wrong.length ? ` ${plural(grade.wrong.length, "pick")} not part of the answer.` : ""}${grade.missed.length ? ` ${plural(grade.missed.length, "answer line")} still to find.` : ""}`
      );
  };

  const tryAgain = () => {
    touched.current = true;
    setPicks(grade.right);
    setPhase("pick");
    setLive("Wrong picks cleared. Pick again, then check.");
  };

  const reveal = () => {
    touched.current = true;
    setFilter(openFilter());
    setPhase("revealed");
    setLive(`The answer: ${answer.map(at).join("; ")}. ${question.why}`);
  };

  const again = () => {
    touched.current = true;
    setFilter(openFilter());
    setPicks([]);
    setPhase("pick");
    setLive("Starting again. All lines shown, no picks.");
  };

  const markFor = (id: string): Mark | null => {
    const picked = picks.includes(id);
    const isAnswer = answer.includes(id);
    if (phase === "pick") return picked ? { label: "Your pick", tone: "accent" } : null;
    if (picked && isAnswer) return { label: "Right line", tone: "good" };
    if (picked) return { label: "Not this one", tone: "warn" };
    if (phase === "revealed" && isAnswer) return { label: "Answer", tone: "good" };
    return null;
  };

  // Up and down arrows move between log lines, Home and End jump to the ends.
  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-line]"));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const j = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : Math.min(buttons.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)));
    buttons[j]?.focus();
  };

  const done = phase === "revealed" || (phase === "checked" && grade.allRight);
  const ask = max === 1 ? "Tap the line that answers the question, then Check." : `Tap the ${max} lines that answer the question, then Check.`;

  let feedback: { tone: "good" | "warn"; head: string; body?: string } | null = null;
  if (phase === "checked" && grade.allRight) feedback = { tone: "good", head: "Right.", body: question.why };
  else if (phase === "checked")
    feedback = {
      tone: "warn",
      head: `Not quite. ${grade.right.length} of ${max} right.`,
      body: [grade.wrong.length ? `${plural(grade.wrong.length, "pick")} marked "Not this one".` : "", grade.missed.length ? `${plural(grade.missed.length, "answer line")} still to find.` : ""].filter(Boolean).join(" "),
    };
  else if (phase === "revealed") feedback = { tone: "good", head: max === 1 ? "The answer line is marked." : "The answer lines are marked.", body: question.why };

  return (
    <BeatFrame
      label={title}
      limits={limits}
      hint={done ? "Again clears your picks and the filters." : phase === "checked" ? "Try again keeps your right picks." : hint ?? ask}
      controls={
        <div ref={controls} className="contents">
          {phase === "pick" ? (
            <>
              <BeatButton onClick={picks.length ? check : () => setLive(max === 1 ? "Pick a line first." : "Pick at least one line first.")}>Check</BeatButton>
              <BeatButton onClick={reveal}>Show answer</BeatButton>
            </>
          ) : done ? (
            <BeatButton onClick={again}>Again</BeatButton>
          ) : (
            <>
              <BeatButton onClick={tryAgain}>Try again</BeatButton>
              <BeatButton onClick={reveal}>Show answer</BeatButton>
            </>
          )}
        </div>
      }
    >
      <div className="min-w-0 space-y-3 p-1">
        <p data-read-aloud-prompt="true" className="text-sm font-semibold leading-snug text-foreground sm:text-base">{question.prompt}</p>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show levels">
          {levels.map((level) => {
            const on = filter.levels.includes(level);
            return (
              <button
                key={level}
                type="button"
                aria-pressed={on}
                onClick={() => changeFilter(toggleLevel(filter, level))}
                className={cn(
                  "inline-flex h-11 items-center gap-1.5 rounded-full border px-3 font-mono text-xs font-semibold transition-colors motion-reduce:transition-none sm:h-9",
                  on ? "border-foreground/30 bg-muted text-foreground" : "border-dashed border-border bg-transparent text-muted-foreground line-through decoration-1",
                  FOCUS_RING
                )}
              >
                <span className={on ? LEVEL_CLASS[level] : undefined}>{LEVEL_TEXT[level]}</span>
                <span className="tabular-nums">{counts[level]}</span>
                <span className="sr-only">{on ? "lines shown" : "lines hidden"}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-40">
            <label htmlFor={searchId} className="mb-1 block text-xs font-semibold text-muted-foreground">
              Search
            </label>
            <input
              id={searchId}
              type="search"
              value={filter.query}
              onChange={(e) => changeFilter({ ...filter, query: e.target.value })}
              placeholder="Words in the line"
              autoComplete="off"
              spellCheck={false}
              className={cn("h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 font-mono text-sm text-foreground placeholder:text-muted-foreground sm:h-9", FOCUS_RING)}
            />
          </div>
          {sources.length > 1 ? (
            <div className="min-w-0 basis-32">
              <label htmlFor={sourceId} className="mb-1 block text-xs font-semibold text-muted-foreground">
                Source
              </label>
              <select
                id={sourceId}
                value={filter.source ?? ""}
                onChange={(e) => changeFilter({ ...filter, source: e.target.value || null })}
                className={cn("h-11 w-full rounded-lg border border-input bg-background px-2 text-sm text-foreground sm:h-9", FOCUS_RING)}
              >
                <option value="">All sources</option>
                {sources.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        <p className="text-xs text-muted-foreground tabular-nums">
          Showing {shown.length} of {lines.length} lines
          {picks.length ? ` · ${plural(picks.length, "line")} picked` : ""}
        </p>

        <div className="w-0 min-w-full max-h-[26rem] overflow-auto overscroll-contain rounded-xl border border-[var(--code-border)] bg-[var(--code-surface)] font-mono text-[12px] leading-[1.5] text-[var(--code-fg)] sm:text-[13px]">
          {shown.length === 0 ? (
            <p className="px-3 py-4 font-sans text-sm text-[var(--code-lang-fg)]">No lines match. Clear the search or turn a level back on.</p>
          ) : (
            <ul aria-label="Log lines" onKeyDown={onListKey} className="m-0 w-max min-w-full list-none p-0 py-1">
              {shown.map((line) => {
                const mark = markFor(line.id);
                return (
                  <li key={line.id}>
                    <button
                      type="button"
                      data-line={line.id}
                      aria-pressed={phase === "pick" ? picks.includes(line.id) : undefined}
                      aria-disabled={phase !== "pick" || undefined}
                      aria-label={`${line.time} ${LEVEL_TEXT[line.level]} ${line.source}: ${line.text}${mark ? `. ${mark.label}` : ""}`}
                      onClick={() => pick(line)}
                      className={cn(
                        "block min-h-11 w-full px-3 py-1.5 text-left transition-colors motion-reduce:transition-none sm:min-h-0 sm:py-1",
                        phase === "pick" ? "hover:bg-foreground/[0.05]" : "cursor-default",
                        mark && ROW_TONE[mark.tone],
                        "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                      )}
                    >
                      <span className="whitespace-pre" aria-hidden>
                        <span className="text-[var(--code-lang-fg)]">{line.time}</span>{" "}
                        <span className={cn("inline-block w-[5ch] font-semibold", LEVEL_CLASS[line.level])}>{LEVEL_TEXT[line.level]}</span>{" "}
                        <span className="text-[var(--code-lang-fg)]">{line.source}</span>{" "}
                        {highlightPieces(line.text, filter.query).map((piece, i) =>
                          piece.match ? (
                            <mark key={i} className="rounded-sm bg-yellow-200 px-px text-inherit dark:bg-yellow-400/35">
                              {piece.text}
                            </mark>
                          ) : (
                            <span key={i}>{piece.text}</span>
                          )
                        )}
                      </span>
                      {mark ? (
                        <span aria-hidden className={cn("mt-1 block w-max rounded-full px-2 py-0.5 font-sans text-[11px] font-semibold ring-1 ring-inset", MARK_CLASS[mark.tone])}>
                          {mark.label}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {feedback ? (
          <div
            className={cn(
              "rounded-xl border-l-4 px-3 py-2 text-sm leading-relaxed text-foreground",
              feedback.tone === "good" ? "border-l-emerald-600 bg-emerald-500/10 dark:border-l-emerald-400" : "border-l-amber-600 bg-amber-500/10 dark:border-l-amber-400"
            )}
          >
            <p className="font-semibold">{feedback.head}</p>
            {feedback.body ? <p>{feedback.body}</p> : null}
          </div>
        ) : null}
      </div>
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
    </BeatFrame>
  );
}
