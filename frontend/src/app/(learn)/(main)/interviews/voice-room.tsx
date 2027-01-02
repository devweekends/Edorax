"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock3,
  FileCheck2,
  Maximize2,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  Timer,
  UserRound,
  Volume2,
} from "lucide-react";
import { motion } from "motion/react";
import {
  ReducedMotionConfig,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from "@animate-ui/react/utils/motion";
import { Button } from "@/components/ui/button";
import { ApiError, apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { LearnerAssignedInterviewView } from "@/shared/api/assigned-interviews";
import { pairInterviewAnswers, type AttemptView, type InterviewAccessView, type InterviewTrackView, type StartAttempt } from "@/shared/api/interviews";
import { InterviewAudio } from "./audio";

const path = "/api/v1/interviews/attempts";

export type InterviewRoomTarget =
  | {
      kind: "track";
      track: InterviewTrackView;
    }
  | {
      kind: "assigned";
      assigned: LearnerAssignedInterviewView;
      inactivityTimeoutSeconds: number;
    }
  | {
      kind: "custom";
      topic: string;
      durationSeconds: number;
      inactivityTimeoutSeconds: number;
    };

const CUSTOM_TOPIC_AREAS = [
  "Core fundamentals",
  "Practical application",
  "Problem-solving and trade-offs",
  "Clarity and structure",
];

function durationLabel(seconds: number) {
  return [Math.floor(seconds / 60) ? Math.floor(seconds / 60) + " min" : "", seconds % 60 ? seconds % 60 + " sec" : ""].filter(Boolean).join(" ");
}

function initialsFor(name: string | null, role: string): string {
  const source = (name?.trim() || role.trim()).split(/\s+/).filter(Boolean);
  if (source.length >= 2) return `${source[0][0]}${source[1][0]}`.toUpperCase();
  return (source[0]?.slice(0, 2) ?? "IN").toUpperCase();
}

function describeTarget(target: InterviewRoomTarget) {
  if (target.kind === "track") {
    return {
      heading: `${target.track.name} interview`,
      roomBadge: `${target.track.name} · Voice room`,
      interviewerLabel: "Interviewer",
      personaLine: null as string | null,
      personaInitials: null as string | null,
      assignedBy: null as string | null,
      brief: null as string | null,
      durationSeconds: target.track.durationSeconds,
      inactivityTimeoutSeconds: target.track.inactivityTimeoutSeconds,
      topics: target.track.topics,
      changeLabel: "Change track",
      latestReportId: null as string | null,
      buildStartBody: (requestId: string): StartAttempt => ({ trackId: target.track.id, requestId }),
    };
  }
  if (target.kind === "assigned") {
    const a = target.assigned;
    const persona = a.interviewerName ? `${a.interviewerName}, ${a.interviewerRole}` : a.interviewerRole;
    return {
      heading: a.title,
      roomBadge: `${persona} · Voice room`,
      interviewerLabel: a.interviewerName?.trim() || a.interviewerRole,
      personaLine: persona,
      personaInitials: initialsFor(a.interviewerName, a.interviewerRole),
      assignedBy: a.organizationName ?? a.assignedByName,
      brief: a.learnerBrief,
      durationSeconds: Math.max(120, a.maxMinutes * 60),
      inactivityTimeoutSeconds: target.inactivityTimeoutSeconds,
      topics: [] as string[],
      changeLabel: "All interviews",
      latestReportId: a.latestReportId ?? null,
      buildStartBody: (requestId: string): StartAttempt => ({ assignedInterviewId: a.id, requestId }),
    };
  }
  return {
    heading: target.topic,
    roomBadge: "Custom topic · Voice room",
    interviewerLabel: "Interviewer",
    personaLine: "Custom topic interview",
    personaInitials: null as string | null,
    assignedBy: null as string | null,
    brief: null as string | null,
    durationSeconds: target.durationSeconds,
    inactivityTimeoutSeconds: target.inactivityTimeoutSeconds,
    topics: CUSTOM_TOPIC_AREAS,
    changeLabel: "Change topic",
    latestReportId: null as string | null,
    buildStartBody: (requestId: string): StartAttempt => ({ customTopic: target.topic, requestId }),
  };
}

/** Flat Edorax brand-kit interviewer portrait. */
function InterviewerAvatar({ className }: { className?: string }) {
  const clipId = useId();
  return (
    <svg viewBox="0 0 120 120" className={className} role="img" aria-label="AI interviewer avatar">
      <defs>
        <clipPath id={clipId}>
          <rect width="120" height="120" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect width="120" height="120" fill="#2434E0" />
        <path d="M33 58 C30 26 46 17 60 17 C74 17 90 26 87 58 L92 100 L28 100 Z" fill="#2B1B14" />
        <path d="M14 124 C14 98 36 88 60 88 C84 88 106 98 106 124 Z" fill="#FFC933" />
        <path d="M50 88 L60 100 L70 88 Z" fill="#F6F7FB" />
        <rect x="52" y="72" width="16" height="20" fill="#DFA27A" />
        <ellipse cx="60" cy="54" rx="22" ry="26" fill="#EDB88E" />
        <path d="M37 48 C39 27 81 25 83 48 C73 36 51 34 37 48 Z" fill="#2B1B14" />
        <circle cx="51" cy="56" r="2.4" fill="#0A0F2C" />
        <circle cx="69" cy="56" r="2.4" fill="#0A0F2C" />
        <path d="M53 67 Q60 73 67 67" stroke="#0A0F2C" strokeWidth="2" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function Countdown({ expiresAt, serverTime }: Pick<AttemptView, "expiresAt" | "serverTime">) {
  const [remaining, setRemaining] = useState(Math.ceil((expiresAt - serverTime) / 1000));
  useEffect(() => {
    const end = performance.now() + expiresAt - serverTime;
    const tick = () => setRemaining(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [expiresAt, serverTime]);
  return (
    <span role="timer" aria-label="Time remaining" className="font-mono text-sm font-semibold tabular-nums">
      {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
    </span>
  );
}

function StageBars({ active, level = 0.65, tone }: { active: boolean; level?: number; tone: "yellow" | "cobalt" }) {
  const weights = [0.45, 0.85, 1, 0.8, 0.5];
  return (
    <div className="flex h-6 items-center gap-1" aria-hidden>
      {weights.map((weight, index) => {
        const height = active ? Math.max(6, Math.min(24, Math.round(6 + level * 20 * weight))) : 5;
        return (
          <span
            key={index}
            className={cn(
              "w-1 rounded-full transition-[height,background-color] duration-100",
              active
                ? tone === "yellow"
                  ? "bg-brand-yellow"
                  : "bg-primary"
                : "bg-background/25",
            )}
            style={{ height: `${height}px` }}
          />
        );
      })}
    </div>
  );
}

function VoiceRoomInner({ target, resumed, access, leave, headingRef }: {
  target: InterviewRoomTarget;
  resumed: AttemptView | null;
  access?: InterviewAccessView | null;
  leave: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const meta = describeTarget(target);
  const isPartnerAssigned = target.kind === "assigned" && Boolean(target.assigned.isPartnerAssigned);
  const usesOwnKey = !access || access.hasOwnKey;
  const offer = !usesOwnKey && !isPartnerAssigned && !access?.isPaidLearner ? access?.creditOffer : undefined;
  const usesPlatformKey = !usesOwnKey && Boolean(access?.platformConfigured) &&
    (Boolean(access?.isPaidLearner) || isPartnerAssigned || Boolean(offer && offer.balance >= offer.cost));
  const canStart = Boolean(resumed) || usesOwnKey || usesPlatformKey;
  const platformLimitReached = usesPlatformKey && access?.remainingToday === 0 && !resumed;
  const { spring, transition } = useMotionTokens();
  const reducedMotion = useShouldReduceMotion();
  const [attempt, setAttempt] = useState(resumed);
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [micCheck, setMicCheck] = useState<"idle" | "active" | "denied">("idle");
  const [micLevel, setMicLevel] = useState(0);
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const outcome = useRef<HTMLParagraphElement>(null);
  const [ending, setEnding] = useState(false);
  const audio = useRef<InterviewAudio | null>(null);
  const micPreviewRef = useRef<{ stop: () => void } | null>(null);
  const requestId = useRef("");

  const hasAnswer = !!attempt && pairInterviewAnswers(attempt.transcript).length > 0;
  const ended = !!attempt && attempt.status !== "ACTIVE";
  const inLiveStage = running && !ended;
  const isListening = inLiveStage && label.toLowerCase().includes("listening");
  const isInterviewerSpeaking = inLiveStage && label.toLowerCase().includes("interviewer");
  const latestTurn = attempt?.transcript.at(-1);

  function stopMicPreview() {
    micPreviewRef.current?.stop();
    micPreviewRef.current = null;
    setMicCheck("idle");
    setMicLevel(0);
  }

  async function toggleMicPreview() {
    if (micCheck === "active") {
      stopMicPreview();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let raf = 0;
      const sample = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        setMicLevel(Math.min(1, sum / (data.length * 64)));
        raf = requestAnimationFrame(sample);
      };
      sample();
      micPreviewRef.current = {
        stop: () => {
          cancelAnimationFrame(raf);
          stream.getTracks().forEach((t) => t.stop());
          void ctx.close();
        },
      };
      setMicCheck("active");
    } catch {
      setMicCheck("denied");
    }
  }

  useEffect(() => {
    const stop = () => {
      micPreviewRef.current?.stop();
      micPreviewRef.current = null;
      audio.current?.stop();
      audio.current = null;
    };
    window.addEventListener("pagehide", stop);
    return () => { window.removeEventListener("pagehide", stop); stop(); };
  }, []);

  useEffect(() => {
    if (!inLiveStage) return;
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreenChange);
    onFullscreenChange();
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [inLiveStage]);

  useEffect(() => {
    if (ended) {
      cancelDialog.current?.close();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      outcome.current?.focus();
    }
  }, [ended]);

  async function start() {
    if (audio.current) return;
    stopMicPreview();
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
    setError("");
    setRunning(true);
    setLabel("Checking Gemini and microphone access...");
    let row = attempt;
    try {
      const call = new InterviewAudio();
      audio.current = call;
      await call.prepare();
      if (audio.current !== call) return;
      if (!row) {
        requestId.current ||= crypto.randomUUID();
        row = await apiFetch<AttemptView>(path, {
          method: "POST",
          json: { ...meta.buildStartBody(requestId.current), ...(offer ? { creditCost: offer.cost } : {}) },
        });
        setAttempt(row);
      }
      if (row.status !== "ACTIVE" || audio.current !== call) return;
      setLabel("Connecting to Gemini...");
      await call.run(row.id, (next, status) => {
        setAttempt(next);
        setLabel(status);
      }, () => setLabel("Connection interrupted. Reconnecting..."));
    } catch (cause) {
      if (!audio.current && row) return;
      setError(cause instanceof ApiError ? cause.message : "Check microphone permission, browser audio support and your connection.");
      if (row) {
        const current = await apiFetch<AttemptView>(path + "/" + row.id).catch(() => null);
        if (current) setAttempt(current);
      }
    } finally {
      audio.current?.stop();
      audio.current = null;
      setRunning(false);
      setLabel("");
    }
  }

  async function end(action: "submit" | "cancel") {
    if (!attempt || ending) return;
    setEnding(true);
    setError("");
    try {
      const result = await apiFetch<AttemptView>(path + "/" + attempt.id + "/" + action, { method: "POST" });
      audio.current?.stop();
      audio.current = null;
      setAttempt(result);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not confirm the session ended. Please retry.");
      const current = await apiFetch<AttemptView>(path + "/" + attempt.id).catch(() => null);
      if (current) setAttempt(current);
    } finally {
      setEnding(false);
    }
  }

  const cancelModal = attempt && !ended ? (
    <dialog
      ref={cancelDialog}
      aria-labelledby="cancel-title"
      aria-describedby="cancel-description"
      className="m-auto w-[min(26rem,90vw)] space-y-4 rounded-xl border border-border bg-card p-6 text-card-foreground backdrop:bg-black/60"
    >
      <h3 id="cancel-title" className="text-lg font-semibold">Cancel this interview?</h3>
      <p id="cancel-description" className="text-sm leading-6 text-muted-foreground">
        Your timer is still running. Cancelling ends the session without a score.
      </p>
      <form method="dialog" className="flex flex-wrap justify-end gap-2">
        <Button type="submit">Keep practising</Button>
        <Button type="submit" variant="outline" onClick={() => void end("cancel")}>Yes, cancel</Button>
      </form>
    </dialog>
  ) : null;

  // Phase 2: Full-screen Google Meet-style live interview room.
  if (inLiveStage) {
    return (
      <motion.div
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={transition.reveal}
        role="dialog"
        aria-modal="true"
        aria-label={`${meta.heading} live interview`}
        className="fixed inset-0 z-[1000] flex flex-col bg-foreground text-background"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-background/15 px-4 py-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <h2 ref={headingRef} tabIndex={-1} className="truncate text-sm font-semibold focus:outline-none sm:text-base">
              {meta.heading}
            </h2>
            <span className="hidden text-xs text-background/60 sm:inline">Live voice</span>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            {attempt && (
              <div className="flex items-center gap-1.5 rounded-md border border-background/20 px-2.5 py-1 text-background">
                <Clock3 className="size-3.5 text-background/70" aria-hidden />
                <Countdown {...attempt} />
              </div>
            )}
            {!isFullscreen && (
              <button
                type="button"
                onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-background/25 px-3 text-xs font-medium text-background hover:bg-background/10"
              >
                <Maximize2 className="size-3.5" aria-hidden />
                <span className="hidden sm:inline">Go full screen</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowTranscript((open) => !open)}
              aria-expanded={showTranscript}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors",
                showTranscript
                  ? "border-background bg-background text-foreground"
                  : "border-background/25 text-background hover:bg-background/10",
              )}
            >
              <MessageSquareText className="size-3.5" aria-hidden />
              <span>Transcript{attempt?.transcript.length ? ` (${attempt.transcript.length})` : ""}</span>
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="flex min-h-0 flex-1 items-center justify-center p-4 sm:p-8">
            <div className="grid w-full max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                className={cn(
                  "relative flex aspect-video min-h-48 flex-col items-center justify-center gap-3 rounded-xl border bg-background/5 p-6 transition-colors",
                  isInterviewerSpeaking ? "border-brand-yellow ring-2 ring-brand-yellow" : "border-background/15",
                )}
              >
                <div className="size-24 overflow-hidden rounded-full border-2 border-background/25 sm:size-28">
                  <InterviewerAvatar className="size-full" />
                </div>
                <StageBars active={isInterviewerSpeaking} tone="yellow" />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <span className="truncate rounded bg-foreground/75 px-2 py-0.5 font-semibold">{meta.interviewerLabel}</span>
                  <span className="flex shrink-0 items-center gap-1.5 text-background/80">
                    <Volume2 className="size-3.5" aria-hidden />
                    {isInterviewerSpeaking ? "Speaking" : "Listening"}
                  </span>
                </div>
              </div>

              <div
                className={cn(
                  "relative flex aspect-video min-h-48 flex-col items-center justify-center gap-3 rounded-xl border bg-background/5 p-6 transition-colors",
                  isListening ? "border-primary ring-2 ring-primary" : "border-background/15",
                )}
              >
                <div className="flex size-24 items-center justify-center rounded-full border-2 border-background/25 bg-background/10 text-background sm:size-28">
                  <UserRound className="size-10" aria-hidden />
                </div>
                <StageBars active={isListening} tone="cobalt" />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <span className="rounded bg-foreground/75 px-2 py-0.5 font-semibold">You</span>
                  <span className="flex items-center gap-1.5 text-background/80">
                    {isListening ? <Mic className="size-3.5 text-primary" aria-hidden /> : <MicOff className="size-3.5" aria-hidden />}
                    {isListening ? "Mic is on" : "Waiting"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {showTranscript && (
            <aside className="flex max-h-[38vh] flex-col border-t border-background/15 bg-card text-card-foreground lg:max-h-none lg:w-96 lg:border-l lg:border-t-0">
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold">
                  Transcript <span className="font-normal text-muted-foreground">· newest first</span>
                </h3>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                {attempt && attempt.transcript.length > 0 ? (
                  <ol
                    tabIndex={0}
                    className="divide-y divide-border focus-visible:outline-2 focus-visible:outline-primary"
                    aria-label="Interview transcript, newest first"
                  >
                    {attempt.transcript.slice().reverse().map((turn, i) => (
                      <li
                        key={turn.at + (attempt.transcript.length - i)}
                        className="break-words py-3 text-sm leading-6 first:pt-0"
                      >
                        <strong className="mb-0.5 block text-xs font-semibold text-muted-foreground">
                          {turn.role === "candidate" ? "You" : meta.interviewerLabel}
                        </strong>
                        <span className="text-foreground">{turn.content}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-muted-foreground">Your conversation transcript will appear here.</p>
                )}
              </div>
            </aside>
          )}
        </div>

        <div
          aria-live="polite"
          className="min-h-20 border-t border-background/15 px-4 py-4 text-center text-base leading-relaxed sm:px-8"
        >
          <p ref={outcome} tabIndex={-1} role="status" className="sr-only">
            {ending ? "Ending interview..." : label}
          </p>
          {latestTurn ? (
            <p className={cn("mx-auto line-clamp-3 max-w-3xl", latestTurn.role === "candidate" ? "text-background/70" : "text-background")}>
              {latestTurn.content}
            </p>
          ) : (
            <p className="mx-auto max-w-3xl text-sm text-background/60">
              {ending ? "Ending interview..." : label}
            </p>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-center gap-3 border-t border-background/15 px-4 py-4">
          <span
            className={cn(
              "inline-flex size-12 items-center justify-center rounded-full border",
              isListening
                ? "border-primary bg-primary text-primary-foreground"
                : "border-background/25 bg-background/10 text-background/70",
            )}
            aria-label={isListening ? "Microphone active" : "Microphone waiting"}
          >
            {isListening ? <Mic className="size-5" aria-hidden /> : <MicOff className="size-5" aria-hidden />}
          </span>
          {attempt && (
            <>
              <Button
                disabled={ending || !hasAnswer}
                title={!hasAnswer ? "Submit becomes available after your first answer." : undefined}
                onClick={() => end("submit")}
                className="h-12 rounded-full bg-ok px-6 font-semibold text-white hover:bg-ok/90"
              >
                <CheckCircle2 className="size-4" aria-hidden />
                Submit
              </Button>
              <Button
                variant="destructive"
                disabled={ending}
                onClick={() => cancelDialog.current?.showModal()}
                className="h-12 rounded-full bg-destructive px-6 font-semibold text-white hover:bg-destructive/90"
              >
                <PhoneOff className="size-4" aria-hidden />
                Cancel interview
              </Button>
            </>
          )}
        </footer>

        {cancelModal}
      </motion.div>
    );
  }

  // Phase 3: Ended session summary, rendered as one clean Paper card.
  if (ended) {
    const submittedCleanly = attempt?.status === "FINISHED" && attempt.reason === "Submitted" && hasAnswer;
    return (
      <motion.section
        initial={reducedMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={transition.reveal}
        className="space-y-6 rounded-xl border border-border bg-card p-6 sm:p-8"
      >
        <div className="space-y-2 border-b border-border pb-5">
          <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-24 text-2xl font-semibold tracking-tight focus:outline-none">
            {meta.heading}
          </h2>
          <p
            ref={outcome}
            tabIndex={-1}
            role="status"
            className={cn("text-sm font-medium", submittedCleanly ? "text-ok" : "text-muted-foreground")}
          >
            {attempt.reason}
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {submittedCleanly && (
            <Link
              href={`/interviews/${encodeURIComponent(attempt.id)}/report`}
              className="inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              View scoring report
            </Link>
          )}
          <Button variant="outline" onClick={leave} className="min-h-11 rounded-full px-5">
            Back to interviews
          </Button>
        </div>

        {attempt.transcript.length > 0 && (
          <div className="space-y-3 border-t border-border pt-5">
            <h3 className="text-sm font-semibold">
              Transcript <span className="font-normal text-muted-foreground">· newest first</span>
            </h3>
            <ol
              tabIndex={0}
              className="max-h-80 space-y-2.5 overflow-y-auto rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
              aria-label="Interview transcript, newest first"
            >
              {attempt.transcript.slice().reverse().map((turn, i) => (
                <li
                  key={turn.at + (attempt.transcript.length - i)}
                  className={cn(
                    "break-words rounded-lg border p-3 text-sm leading-6",
                    turn.role === "candidate" ? "border-primary/20 bg-secondary/50" : "border-border bg-muted/40",
                  )}
                >
                  <strong className="mb-0.5 block text-xs font-semibold text-muted-foreground">
                    {turn.role === "candidate" ? "You" : meta.interviewerLabel}
                  </strong>
                  {turn.content}
                </li>
              ))}
            </ol>
          </div>
        )}
      </motion.section>
    );
  }

  // Phase 1: Google Meet-style Pre-Join Green Room (left studio preview + right join panel).
  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={transition.reveal}
      className="space-y-5"
    >
      {!attempt && (
        <button
          type="button"
          onClick={() => { stopMicPreview(); leave(); }}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          All interviews
        </button>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr] lg:items-start">
        <div className="overflow-hidden rounded-2xl border border-border bg-foreground text-background">
          <div className="relative flex aspect-video min-h-68 flex-col items-center justify-center gap-3.5 p-6 pb-14">
            <div className="absolute left-4 top-4 max-w-[75%] truncate rounded-md bg-background/10 px-2.5 py-1 text-xs font-medium text-background/90">
              {meta.roomBadge}
            </div>
            {attempt && (
              <div className="absolute right-4 top-4 flex items-center gap-1.5 rounded-md border border-background/20 bg-foreground/80 px-2.5 py-1 text-background">
                <Clock3 className="size-3.5 text-background/70" aria-hidden />
                <Countdown {...attempt} />
              </div>
            )}

            <div className="size-24 overflow-hidden rounded-full border-2 border-background/25 sm:size-28">
              <InterviewerAvatar className="size-full" />
            </div>

            <div className="text-center">
              <p className="text-sm font-semibold text-background">{meta.interviewerLabel} is ready</p>
              <p className="mt-0.5 text-xs text-background/65">
                {micCheck === "active"
                  ? "Microphone is picking up audio"
                  : micCheck === "denied"
                    ? "Microphone permission was blocked"
                    : "Opens full screen when you join"}
              </p>
            </div>

            <StageBars active={micCheck === "active"} level={Math.max(0.15, micLevel)} tone="cobalt" />

            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 border-t border-background/15 px-4 py-2.5">
              <span className="text-xs text-background/70">Audio only · Transcript saved</span>
              <button
                type="button"
                onClick={() => void toggleMicPreview()}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors",
                  micCheck === "active"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-background/25 text-background hover:bg-background/10",
                )}
              >
                {micCheck === "active" ? <Mic className="size-3.5" aria-hidden /> : <MicOff className="size-3.5" aria-hidden />}
                {micCheck === "active" ? "Stop mic test" : "Test microphone"}
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-5 rounded-2xl border border-border bg-card p-6">
          <div className="space-y-2">
            {meta.personaLine && (
              <div className="flex items-center gap-2.5">
                {meta.personaInitials && (
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-md bg-secondary font-mono text-xs font-bold text-primary"
                  >
                    {meta.personaInitials}
                  </span>
                )}
                <p className="text-xs font-medium text-muted-foreground">
                  {meta.personaLine}
                  {meta.assignedBy ? ` · Assigned by ${meta.assignedBy}` : ""}
                </p>
              </div>
            )}
            <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-24 text-2xl font-semibold tracking-tight focus:outline-none">
              {meta.heading}
            </h2>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Clock3 className="size-4 text-primary" aria-hidden />
                {durationLabel(meta.durationSeconds)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Timer className="size-4 text-muted-foreground" aria-hidden />
                {meta.inactivityTimeoutSeconds}s silence timeout
              </span>
            </div>
          </div>

          {meta.brief && (
            <p className="border-t border-border pt-4 text-sm leading-6 text-muted-foreground">
              {meta.brief}
            </p>
          )}

          {meta.topics.length > 0 && (
            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-xs font-medium text-muted-foreground">Topics covered</p>
              <ul className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
                {meta.topics.map((name) => (
                  <li key={name} className="flex items-center gap-2 text-sm text-foreground">
                    <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
                    <span>{name}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {meta.latestReportId && !attempt && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <FileCheck2 className="size-3.5 text-primary" aria-hidden />
                Previous attempt scored
              </span>
              <Link
                href={`/interviews/${encodeURIComponent(meta.latestReportId)}/report`}
                className="font-medium text-primary underline underline-offset-4"
              >
                View report
              </Link>
            </div>
          )}

          <p ref={outcome} tabIndex={-1} role="status" className="text-sm font-medium text-foreground empty:sr-only">
            {ending ? "Ending interview..." : label}
          </p>

          {error && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <motion.div
              whileTap={reducedMotion ? undefined : { scale: scale.press }}
              transition={spring.press}
              className="flex-1"
            >
              <Button onClick={start} disabled={ending || !canStart || platformLimitReached} className="h-12 w-full rounded-full px-6 text-sm font-semibold">
                <Mic className="size-4" aria-hidden />
                {attempt ? "Resume interview" : offer ? "Start for " + offer.cost + " Build Credits" : "Start interview"}
              </Button>
            </motion.div>
            {!attempt && (
              <Button
                variant="outline"
                onClick={() => { stopMicPreview(); leave(); }}
                className="h-12 rounded-full px-5"
              >
                {meta.changeLabel}
              </Button>
            )}
          </div>

          {offer && !attempt && (
            <p className="text-sm text-muted-foreground">
              You have {offer.balance} Build Credits. {offer.balance < offer.cost
                ? "You need " + (offer.cost - offer.balance) + " more credits or a personal Gemini key."
                : "Starting spends " + offer.cost + " credits once. Reconnecting is free. Abandoned interviews with no turns are refunded."}
            </p>
          )}
          {usesOwnKey ? (
            <p className="text-xs leading-5 text-muted-foreground">
              Your voice audio goes to Gemini and your transcript is saved for scoring. Calls use your Gemini API key and may incur charges on your key.{" "}
              <Link className="font-medium text-primary underline underline-offset-4" href="/settings/profile#interview-gemini-key">
                Manage your Gemini interview key
              </Link>
            </p>
          ) : usesPlatformKey ? (
            <p className="text-xs leading-5 text-muted-foreground">
              Runs on Edorax&apos;s Gemini key (no personal API key needed). Your voice audio goes to Gemini and your transcript is saved for scoring.
              {typeof access?.remainingToday === "number" && typeof access?.dailyLimit === "number"
                ? ` ${access.remainingToday} of ${access.dailyLimit} daily sessions left today.`
                : ""}{" "}
              {platformLimitReached && (
                <Link className="font-medium text-primary underline underline-offset-4" href="/settings/profile#interview-gemini-key">
                  Add your own Gemini key to continue
                </Link>
              )}
            </p>
          ) : (
            <p className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs leading-5 text-foreground">
              To start this interview, enrol in a paid course, open an interview assigned on Pathment, or add your own Gemini key in settings.{" "}
              <Link className="font-semibold text-primary underline underline-offset-4" href="/catalog">
                Browse courses
              </Link>{" "}
              ·{" "}
              <Link className="font-semibold text-primary underline underline-offset-4" href="/settings/profile#interview-gemini-key">
                Add Gemini key
              </Link>
            </p>
          )}

          {attempt && (
            <div className="space-y-2 border-t border-border pt-4">
              <div className="flex flex-wrap gap-2">
                <Button disabled={ending || !hasAnswer} onClick={() => end("submit")} variant="secondary" className="min-h-10 rounded-full px-4">
                  <CheckCircle2 className="size-4" aria-hidden />
                  Submit
                </Button>
                <Button variant="outline" disabled={ending} onClick={() => cancelDialog.current?.showModal()} className="min-h-10 rounded-full px-4">
                  Cancel interview
                </Button>
              </div>
              {!hasAnswer && <p className="text-xs text-muted-foreground">Submit becomes available after your first answer.</p>}
            </div>
          )}
        </div>
      </div>

      {cancelModal}
    </motion.section>
  );
}

export function VoiceRoom(props: {
  target: InterviewRoomTarget;
  resumed: AttemptView | null;
  access?: InterviewAccessView | null;
  leave: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <ReducedMotionConfig>
      <VoiceRoomInner {...props} />
    </ReducedMotionConfig>
  );
}
