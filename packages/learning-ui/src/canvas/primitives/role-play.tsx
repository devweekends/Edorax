"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { BeatButton, BeatFrame } from "./beat-frame";
import { useReducedMotion } from "./beat-parts";
import { FOCUS_RING, TONES, type Tone } from "./tones";
import {
  TONE_LABEL,
  backOneStep,
  currentNode,
  isRolePlayOver,
  matchChoice,
  pickChoice,
  startRolePlay,
  tallyReplies,
  transcript,
  type RolePlayData,
  type RolePlayState,
  type RolePlayTone,
} from "../models/role-play";

// A scripted conversation to practise: the character's lines on the left, the
// learner's picked replies on the right. After each pick a chip says how
// strong the reply was (amber for weak, never red) and why, then the
// character answers. Optional voice: the character's lines can be read
// aloud, and the learner can answer by speaking; the spoken words are matched
// to the closest reply. Every browser speech API is feature-detected after
// mount, so server rendering shows the plain chat.

const CHOICE_TONE: Record<RolePlayTone, Tone> = { good: "good", okay: "accent", weak: "warn" };

/** The parts of the Web Speech recognition API this canvas uses. Not in every TypeScript DOM lib, so typed here. */
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function RolePlay(props: RolePlayData) {
  const { title, limits, character, learnerRole, goal } = props;
  const [state, setState] = useState<RolePlayState>(startRolePlay);
  const [canSpeak, setCanSpeak] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const reduced = useReducedMotion();
  const recRef = useRef<Recognition | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const choicesRef = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  // Latest state for the recognition callbacks, which outlive a render.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const node = currentNode(props, state);
  const over = isRolePlayOver(props, state);
  const messages = transcript(props, state);
  const lastLine = [...messages].reverse().find((m) => m.who === "character")?.text ?? "";
  const lastReply = [...messages].reverse().find((m) => m.who === "learner");

  // Feature-detect speech after mount only, so the server and first client render match.
  useEffect(() => {
    setCanSpeak(typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function");
    setCanListen(recognitionCtor() !== null);
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
      recRef.current?.abort();
      recRef.current = null;
    };
  }, []);

  // Read the character's newest line aloud when the toggle is on.
  useEffect(() => {
    if (!canSpeak || !readAloud || !lastLine) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new window.SpeechSynthesisUtterance(lastLine);
    const en = synth.getVoices().find((v) => /^en/i.test(v.lang));
    if (en) u.voice = en;
    synth.speak(u);
  }, [canSpeak, readAloud, lastLine]);

  // Keep the newest message in view, and the keyboard on the next action.
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTo({ top: log.scrollHeight, behavior: reduced ? "auto" : "smooth" });
    if (touched.current) choicesRef.current?.querySelector("button")?.focus();
  }, [state, reduced]);

  const act = (next: RolePlayState) => {
    touched.current = true;
    setVoiceNote("");
    setState(next);
  };

  const toggleRead = () => {
    if (readAloud && canSpeak) window.speechSynthesis.cancel();
    setReadAloud(!readAloud);
  };

  const listen = () => {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    if (canSpeak) window.speechSynthesis.cancel();
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let heard = "";
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) heard += e.results[i][0]?.transcript ?? "";
    };
    rec.onerror = (e) => {
      setVoiceNote(e.error === "not-allowed" ? "The microphone is blocked. Allow it in the browser, or tap a reply." : "Could not hear you. Try again, or tap a reply.");
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      const said = heard.trim();
      if (!said) return;
      const now = stateRef.current;
      const choices = currentNode(props, now)?.choices ?? [];
      const match = matchChoice(said, choices);
      if (match.index === null) {
        setVoiceNote(`You said: "${said}". No reply matched well enough. Tap the reply you meant.`);
        return;
      }
      touched.current = true;
      setVoiceNote(`You said: "${said}". Closest reply: "${choices[match.index].text}".`);
      setState(pickChoice(props, now, match.index));
    };
    recRef.current = rec;
    setVoiceNote("Listening. Say your reply, then stop.");
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
      recRef.current = null;
      setVoiceNote("Could not start the microphone. Tap a reply instead.");
    }
  };

  const tally = tallyReplies(props, state);
  const live = over
    ? `Conversation over. ${node?.ending?.verdict ?? ""}. ${tally.good} strong, ${tally.okay} okay, ${tally.weak} weak replies.`
    : lastReply
      ? `${TONE_LABEL[lastReply.tone]}. ${lastReply.feedback} ${character.name} says: ${lastLine}`
      : `${character.name} says: ${lastLine}`;

  const fadeIn = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-300";

  return (
    <BeatFrame
      label={title}
      limits={limits}
      hint={over ? "Try again starts the same conversation from the top." : "Pick the reply you would give."}
      controls={
        <>
          {state.steps.length > 0 ? <BeatButton onClick={() => act(backOneStep(state))}>Back one step</BeatButton> : null}
          {over ? <BeatButton onClick={() => act(startRolePlay())}>Try again</BeatButton> : null}
          {canSpeak ? (
            <BeatButton pressed={readAloud} onClick={toggleRead}>
              {readAloud ? "Read aloud: on" : "Read aloud: off"}
            </BeatButton>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-3 p-1 text-sm">
        <div className="flex items-center gap-3">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-sm font-bold text-foreground ring-1 ring-border">
            {initials(character.name)}
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-foreground">{character.name}</p>
            <p className="text-xs text-muted-foreground">{character.role}</p>
          </div>
          <p className="ml-auto max-w-[45%] text-right text-xs text-muted-foreground">{learnerRole}</p>
        </div>
        {goal ? (
          <p data-read-aloud-prompt="true" className="rounded-lg bg-muted/50 px-3 py-2 text-foreground">
            <span className="font-semibold">Your goal: </span>
            {goal}
          </p>
        ) : null}

        <div
          ref={logRef}
          role="log"
          tabIndex={0}
          aria-label={`Conversation with ${character.name}`}
          className={cn("flex max-h-[28rem] flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-background/60 p-2 sm:p-3", FOCUS_RING)}
        >
          {messages.map((m, i) =>
            m.who === "character" ? (
              <div key={i} className={cn("flex max-w-[85%] flex-col items-start gap-0.5 self-start", i > 0 && fadeIn)}>
                <span className="px-1 text-xs font-medium text-muted-foreground">{character.name}</span>
                <p className="rounded-2xl rounded-tl-sm bg-muted px-3 py-2 leading-relaxed text-foreground">{m.text}</p>
              </div>
            ) : (
              <div key={i} className={cn("flex max-w-[85%] flex-col items-end gap-1 self-end", fadeIn)}>
                <span className="px-1 text-xs font-medium text-muted-foreground">You</span>
                <p className="rounded-2xl rounded-tr-sm bg-blue-600 px-3 py-2 leading-relaxed text-white dark:bg-blue-400 dark:text-blue-950">{m.text}</p>
                <p className={cn("rounded-lg px-2.5 py-1.5 text-xs leading-snug ring-1 ring-inset", TONES[CHOICE_TONE[m.tone]].chip)}>
                  <span className="font-semibold">{TONE_LABEL[m.tone]}. </span>
                  {m.feedback}
                </p>
              </div>
            )
          )}
        </div>

        {over && node?.ending ? (
          <div className={cn("rounded-xl px-3 py-3 ring-1 ring-inset", TONES[node.ending.tone].chip, fadeIn)}>
            <p className="text-xs font-semibold uppercase tracking-wide">Conversation over</p>
            <p className="mt-1 text-base font-bold">{node.ending.verdict}</p>
            <p className="mt-1 leading-relaxed">{node.ending.summary}</p>
            <ul className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
              {(["good", "okay", "weak"] as const).map((t) => (
                <li key={t} className={cn("rounded-full bg-card px-2.5 py-1 text-foreground ring-1 ring-inset ring-border")}>
                  {TONE_LABEL[t]}: {tally[t]}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {!over && node?.choices ? (
          <div ref={choicesRef} className="flex flex-col gap-2" role="group" aria-label="Your reply">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your reply</p>
            {node.choices.map((c, i) => (
              <button
                key={i}
                type="button"
                onClick={() => act(pickChoice(props, state, i))}
                className={cn(
                  "min-h-11 w-full rounded-xl border border-border bg-card px-3 py-2 text-left leading-snug text-foreground transition-colors hover:border-blue-600 hover:bg-blue-50 motion-reduce:transition-none dark:hover:border-blue-400 dark:hover:bg-blue-500/15",
                  FOCUS_RING
                )}
              >
                {c.text}
              </button>
            ))}
            {canListen ? (
              <button
                type="button"
                onClick={listen}
                aria-pressed={listening}
                className={cn(
                  "inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-full border px-4 text-sm font-semibold",
                  listening
                    ? "border-blue-600 bg-blue-600 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-blue-950"
                    : "border-border bg-card text-foreground hover:bg-muted",
                  FOCUS_RING
                )}
              >
                <svg aria-hidden viewBox="0 0 24 24" className="size-4 fill-none stroke-current" strokeWidth={2} strokeLinecap="round">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
                {listening ? "Listening, tap to stop" : "Answer by voice"}
              </button>
            ) : null}
            {voiceNote ? <p className="text-sm text-foreground">{voiceNote}</p> : null}
          </div>
        ) : null}
      </div>
      <p className="sr-only" aria-live="polite">
        {voiceNote ? `${voiceNote} ` : ""}
        {live}
      </p>
    </BeatFrame>
  );
}
