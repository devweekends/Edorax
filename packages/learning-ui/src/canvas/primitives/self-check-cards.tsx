"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { BeatButton, BeatFrame } from "./beat-frame";
import { useReducedMotion } from "./beat-parts";
import { TONES } from "./tones";
import {
  currentCardId,
  gradeCard,
  isRoundDone,
  revealCard,
  reviewNotYet,
  startSelfCheck,
  type SelfCheckCardsData,
  type SelfCheckState,
} from "../models/self-check-cards";

// Flash cards the learner grades on their own: read the front, recall the
// answer, flip, then say "I knew it" or "Not yet". At the end of a round the
// "not yet" cards can run again by themselves. The flip squashes the card to
// an edge and opens it on the other face; under reduced motion it swaps at once.

const FLIP_MS = 180;

export function SelfCheckCards({ title, limits, cards, deckLabel }: SelfCheckCardsData) {
  const [state, setState] = useState<SelfCheckState>(() => startSelfCheck(cards));
  // What the card shows. It follows `state` once the card has narrowed to an edge, so the face swaps while it is thin.
  const [shown, setShown] = useState<SelfCheckState>(state);
  const [thin, setThin] = useState(false);
  const [hintOpen, setHintOpen] = useState(false);
  const reduced = useReducedMotion();
  const controls = useRef<HTMLDivElement>(null);
  const touched = useRef(false);

  useEffect(() => {
    if (shown === state) return;
    if (reduced) {
      setShown(state);
      return;
    }
    setThin(true);
    const t = setTimeout(() => {
      setShown(state);
      setThin(false);
    }, FLIP_MS);
    return () => clearTimeout(t);
  }, [state, shown, reduced]);

  // The pressed button goes away; keep keyboard focus on the next action.
  useEffect(() => {
    if (touched.current) controls.current?.querySelector("button")?.focus();
  }, [state]);

  const act = (next: SelfCheckState) => {
    touched.current = true;
    setHintOpen(false);
    setState(next);
  };

  const byId = (id: string | null) => cards.find((c) => c.id === id);
  const done = isRoundDone(state);
  const card = byId(currentCardId(state));
  const n = state.queue.length;

  const sDone = isRoundDone(shown);
  const sCard = byId(currentCardId(shown));
  const sN = shown.queue.length;
  const allKnown = sDone && shown.known.length === sN;
  const reviewLabel = shown.round > 1 ? `Review round ${shown.round - 1}` : (deckLabel ?? "Self-check");

  const live = done
    ? `Round finished. You knew ${state.known.length} of ${n}.${state.notYet.length ? ` ${state.notYet.length} not yet.` : ""}`
    : state.revealed && card
      ? `Answer: ${card.back}. Did you know it?`
      : card
        ? `Card ${state.index + 1} of ${n}: ${card.front}`
        : "";

  let face;
  if (sDone) {
    face = (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Round finished</p>
        <p className={cn("text-2xl font-bold", allKnown ? "text-emerald-800 dark:text-emerald-200" : "text-foreground")}>
          You knew {shown.known.length} of {sN}
        </p>
        <p className="text-sm text-foreground">
          {allKnown ? "Every card in this round. Good recall." : `${shown.notYet.length} ${shown.notYet.length === 1 ? "card is" : "cards are"} not yet there. Review them while they are fresh.`}
        </p>
      </div>
    );
  } else if (sCard && !shown.revealed) {
    face = (
      <>
        <p data-read-aloud-prompt="true" className="text-center text-lg font-bold leading-snug text-foreground sm:text-xl">{sCard.front}</p>
        {sCard.hint && hintOpen ? (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-center text-sm text-foreground">
            <span className="font-semibold">Hint: </span>
            {sCard.hint}
          </p>
        ) : null}
        <p className="text-center text-xs font-medium text-muted-foreground">Say the answer to yourself, then flip.</p>
      </>
    );
  } else if (sCard) {
    face = (
      <>
        <p className="text-center text-sm font-medium text-muted-foreground">{sCard.front}</p>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Answer</p>
        <p className="text-base font-semibold leading-relaxed text-foreground">{sCard.back}</p>
        <p className="text-center text-xs font-medium text-muted-foreground">Be honest. Not yet is useful.</p>
      </>
    );
  }

  const notYetCount = state.notYet.length;
  return (
    <BeatFrame
      label={title}
      limits={limits}
      hint={done ? undefined : state.revealed ? "Did you know it before you flipped?" : undefined}
      controls={
        <div ref={controls} className="contents">
          {done ? (
            <>
              {notYetCount > 0 ? (
                <BeatButton onClick={() => act(reviewNotYet(state))}>{`Review the ${notYetCount} not yet ${notYetCount === 1 ? "card" : "cards"}`}</BeatButton>
              ) : null}
              <BeatButton onClick={() => act(startSelfCheck(cards))}>Start over</BeatButton>
            </>
          ) : state.revealed ? (
            <>
              <BeatButton onClick={() => act(gradeCard(state, true))}>I knew it</BeatButton>
              <BeatButton onClick={() => act(gradeCard(state, false))}>Not yet</BeatButton>
            </>
          ) : (
            <>
              <BeatButton onClick={() => act(revealCard(state))}>Show answer</BeatButton>
              {card?.hint ? (
                <BeatButton pressed={hintOpen} onClick={() => setHintOpen(!hintOpen)}>{hintOpen ? "Hide hint" : "Show hint"}</BeatButton>
              ) : null}
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-2 p-1">
        <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <span>{reviewLabel}</span>
          {!sDone ? (
            <span className="tabular-nums normal-case">
              Card {shown.index + 1} of {sN}
            </span>
          ) : null}
        </div>
        {!sDone ? (
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", TONES.accent.bar)} style={{ width: `${(shown.index / sN) * 100}%` }} />
          </div>
        ) : null}
        <div
          className="transition-transform duration-[180ms] ease-in-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${thin ? 0.04 : 1})` }}
        >
          <div
            className={cn(
              "flex min-h-56 flex-col justify-center gap-3 rounded-2xl border-2 bg-card px-4 py-5 shadow-sm",
              allKnown ? "border-emerald-600 dark:border-emerald-400" : shown.revealed ? "border-blue-600 dark:border-blue-400" : "border-border"
            )}
          >
            {face}
          </div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
    </BeatFrame>
  );
}
