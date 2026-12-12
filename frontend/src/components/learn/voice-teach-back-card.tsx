"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bookmark,
  Check,
  CheckCircle2,
  HelpCircle,
  Keyboard,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  PhoneCall,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import { toast } from "@/components/ui/app-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiFetch } from "@/lib/api-client";
import { checkpointPrefetch } from "@/lib/read-aloud/checkpoint-prefetch-cache";
import { buildTeachBackExcerpt } from "@/lib/read-aloud/prompts";
import { buildTeachBackFeedbackSpeech } from "@/lib/read-aloud/teacher-voice-script";
import type { GuidedCheckpointInfo } from "@/lib/read-aloud/types";
import { saveTutorNoteToChapter } from "@/lib/save-tutor-note";
import { cn } from "@/lib/utils";
import { transcribeVoiceAudio } from "@/lib/voice-client";
import type {
  ChapterTeachBackEvaluateResponse,
  ChapterTeachBackEvaluation,
  ChapterTeachBackPromptResponse,
  ChapterTeachBackVerdict,
} from "@/shared/api/chapters";

const MAX_RECORDING_SECONDS = 45;

const MAX_SPOKEN_TEACHBACK_KEYS = 120;
const spokenTeachBackKeys = new Set<string>();

function markTeachBackSpoken(key: string): void {
  if (spokenTeachBackKeys.has(key)) {
    spokenTeachBackKeys.delete(key);
  } else if (spokenTeachBackKeys.size >= MAX_SPOKEN_TEACHBACK_KEYS) {
    const oldest = spokenTeachBackKeys.values().next().value;
    if (oldest !== undefined) spokenTeachBackKeys.delete(oldest);
  }
  spokenTeachBackKeys.add(key);
}

const VERDICT_META: Record<
  ChapterTeachBackVerdict,
  { label: string; badgeClass: string; isStrong: boolean }
> = {
  strong: {
    label: "Strong explanation",
    badgeClass: "border-ok/50 bg-ok-soft text-foreground",
    isStrong: true,
  },
  partial: {
    label: "Good start, almost there",
    badgeClass: "border-amber-500/40 bg-amber-500/10 text-foreground",
    isStrong: false,
  },
  needs_review: {
    label: "Needs quick review",
    badgeClass: "border-destructive/40 bg-destructive/10 text-foreground",
    isStrong: false,
  },
};

function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return undefined;
}

function formatError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.message) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function VoiceTeachBackCard({
  chapterId,
  checkpoint,
  onSwitchToQuiz,
  onOpenLiveVoice,
  onJumpToPassage,
}: {
  chapterId: string;
  checkpoint: GuidedCheckpointInfo;
  onSwitchToQuiz: () => void;
  onOpenLiveVoice: () => void;
  onJumpToPassage?: () => void;
}) {
  const { ask, personalization, recordTeachBackResult } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  const router = useRouter();

  const [mode, setMode] = useState<"speak" | "cant-speak" | "type">("speak");
  const [promptData, setPromptData] = useState<{
    question: string;
    keyPoints: string[];
    rubricToken: string;
  } | null>(null);
  const [loadingPrompt, setLoadingPrompt] = useState(true);
  const [promptError, setPromptError] = useState<string | null>(null);

  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [evaluating, setEvaluating] = useState(false);
  const [evalPhase, setEvalPhase] = useState<"transcribing" | "checking">("checking");
  const [micDenied, setMicDenied] = useState(false);
  const [typedText, setTypedText] = useState("");
  const [transcript, setTranscript] = useState("");
  const [evaluation, setEvaluation] = useState<ChapterTeachBackEvaluation | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);

  const askRef = useRef(ask);
  const personalizationRef = useRef(personalization);
  const recordTeachBackRef = useRef(recordTeachBackResult);
  useEffect(() => {
    askRef.current = ask;
    personalizationRef.current = personalization;
    recordTeachBackRef.current = recordTeachBackResult;
  }, [ask, personalization, recordTeachBackResult]);

  const readAloudRef = useRef(readAloud);
  useEffect(() => {
    readAloudRef.current = readAloud;
  }, [readAloud]);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const autoStopTriggeredRef = useRef(false);
  const lastSpokenPromptRef = useRef<string>("");
  const lastSpokenEvalRef = useRef<string>("");
  const promptCacheKeyRef = useRef<string>("");

  const stopTracksAndTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    const readAloudInstance = readAloudRef;
    return () => {
      try {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          recorderRef.current.stop();
        }
      } catch {
        // Ignore recorder cleanup errors on unmount.
      }
      recorderRef.current = null;
      stopTracksAndTimer();
      readAloudInstance.current?.stopSnippet("tb-");
    };
  }, [stopTracksAndTimer]);

  // Generate 1-shot teach-back prompt grounded in this checkpoint's excerpt.
  useEffect(() => {
    const reqKey = `${chapterId}:${checkpoint.id}`;
    if (promptCacheKeyRef.current === reqKey && promptData) return;

    let cancelled = false;
    setLoadingPrompt(true);
    setPromptError(null);
    setPromptData(null);
    setEvaluation(null);
    setTranscript("");
    setActionError(null);

    const effectiveExcerpt = buildTeachBackExcerpt(checkpoint.heading, checkpoint.excerpt);
    const activeDepth = askRef.current.depth;
    const prefetched = checkpointPrefetch.getOrWaitTeachBackPrompt({
      chapterId,
      topic: checkpoint.heading,
      excerpt: effectiveExcerpt,
      depth: activeDepth,
    });

    void (
      prefetched ??
      apiFetch<ChapterTeachBackPromptResponse>(`/api/v1/chapters/${chapterId}/teach-back/prompt`, {
        method: "POST",
        json: {
          topic: checkpoint.heading,
          excerpt: effectiveExcerpt,
          depth: activeDepth,
        },
      })
    )
      .then((res) => {
        if (cancelled) return;
        promptCacheKeyRef.current = reqKey;
        setPromptData({
          question: res.question,
          keyPoints: res.keyPoints,
          rubricToken: res.rubricToken,
        });
        askRef.current.setStatus((curr) =>
          curr ? { ...curr, remaining: res.remaining, dailyLimit: res.dailyLimit } : curr
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setPromptError(formatError(err, "Could not prepare voice teach-back right now."));
      })
      .finally(() => {
        if (!cancelled) setLoadingPrompt(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterId, checkpoint.id, checkpoint.heading, checkpoint.excerpt]);

  const qSpeakId = `tb-q-${checkpoint.id}`;
  const fbSpeakId = `tb-fb-${checkpoint.id}`;

  // Auto-speak the prompt question once when Auto-read is enabled and learner has not started answering.
  useEffect(() => {
    const ra = readAloudRef.current;
    if (
      !ra?.enabled ||
      !ra.settings.autoSpeakAnswers ||
      !promptData?.question ||
      recording ||
      evaluating ||
      evaluation ||
      typedText.trim().length > 0
    ) {
      return;
    }
    const key = `${checkpoint.id}:q:${promptData.question}`;
    if (lastSpokenPromptRef.current === key || spokenTeachBackKeys.has(key)) return;
    lastSpokenPromptRef.current = key;
    markTeachBackSpoken(key);
    ra.speakSnippet(promptData.question, qSpeakId);
  }, [checkpoint.id, evaluating, evaluation, promptData, qSpeakId, recording, typedText]);

  // Auto-speak the verdict + feedback once when Auto-read is enabled.
  useEffect(() => {
    const ra = readAloudRef.current;
    if (!ra?.enabled || !ra.settings.autoSpeakAnswers || !evaluation) return;
    const key = `${checkpoint.id}:eval:${evaluation.verdict}:${evaluation.feedback}`;
    if (lastSpokenEvalRef.current === key || spokenTeachBackKeys.has(key)) return;
    lastSpokenEvalRef.current = key;
    markTeachBackSpoken(key);
    ra.speakSnippet(buildTeachBackFeedbackSpeech(evaluation), fbSpeakId);
  }, [checkpoint.id, evaluation, fbSpeakId]);

  const runEvaluation = useCallback(
    async (answerText: string) => {
      if (!promptData) return;
      readAloudRef.current?.stopSnippet("tb-");
      setEvaluating(true);
      setEvalPhase("checking");
      setActionError(null);
      try {
        const res = await apiFetch<ChapterTeachBackEvaluateResponse>(
          `/api/v1/chapters/${chapterId}/teach-back/evaluate`,
          {
            method: "POST",
            json: {
              rubricToken: promptData.rubricToken,
              answer: answerText.trim().slice(0, 1600),
            },
          }
        );
        askRef.current.setStatus((curr) =>
          curr ? { ...curr, remaining: res.remaining, dailyLimit: res.dailyLimit } : curr
        );
        personalizationRef.current.recordOutcome({
          topic: checkpoint.heading || "Chapter teach-back",
          correct: res.verdict === "strong",
          ...(res.verdict !== "strong" && res.missedPoint ? { misconception: res.missedPoint } : {}),
        });
        recordTeachBackRef.current(res.verdict);
        setTranscript(answerText.trim());
        setEvaluation({
          verdict: res.verdict,
          feedback: res.feedback,
          ...(res.missedPoint ? { missedPoint: res.missedPoint } : {}),
          ...(res.followUpTip ? { followUpTip: res.followUpTip } : {}),
        });
      } catch (err) {
        setActionError(formatError(err, "Could not evaluate your answer just now."));
      } finally {
        setEvaluating(false);
      }
    },
    [chapterId, checkpoint, promptData]
  );

  const handleCancelRecording = useCallback(() => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== "inactive") {
      rec.onstop = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop errors on cancel.
      }
    }
    chunksRef.current = [];
    stopTracksAndTimer();
    setRecording(false);
    setRecSeconds(0);
  }, [stopTracksAndTimer]);

  const handleStopAndEvaluate = useCallback(async () => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecording(false);
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (!rec || !promptData) {
      stopTracksAndTimer();
      return;
    }

    setEvaluating(true);
    setEvalPhase("transcribing");
    setActionError(null);

    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        if (rec.state === "inactive") {
          const mime = rec.mimeType || "audio/webm";
          resolve(new Blob(chunksRef.current, { type: mime }));
          return;
        }
        rec.onstop = () => {
          const mime = rec.mimeType || "audio/webm";
          resolve(new Blob(chunksRef.current, { type: mime }));
        };
        rec.onerror = () => reject(new Error("Could not finish recording."));
        try {
          rec.stop();
        } catch (err) {
          reject(err);
        }
      });

      stopTracksAndTimer();
      chunksRef.current = [];

      if (blob.size < 256) {
        setActionError("No clear speech detected — try speaking again or type your answer.");
        setEvaluating(false);
        return;
      }

      const spokenText = (
        await transcribeVoiceAudio(blob, `${checkpoint.heading}: ${promptData.question}`)
      ).trim();

      if (!spokenText) {
        setActionError("No clear speech detected — try speaking again or type your answer.");
        setEvaluating(false);
        return;
      }

      await runEvaluation(spokenText);
    } catch (err) {
      stopTracksAndTimer();
      chunksRef.current = [];
      setActionError(formatError(err, "Could not transcribe your recording. Try typing instead."));
      setEvaluating(false);
    }
  }, [checkpoint.heading, promptData, runEvaluation, stopTracksAndTimer]);

  const stopAndEvalRef = useRef(handleStopAndEvaluate);
  useEffect(() => {
    stopAndEvalRef.current = handleStopAndEvaluate;
  }, [handleStopAndEvaluate]);

  // Auto-stop at MAX_RECORDING_SECONDS so clips stay short and responsive.
  useEffect(() => {
    if (!recording || recSeconds < MAX_RECORDING_SECONDS || autoStopTriggeredRef.current) return;
    autoStopTriggeredRef.current = true;
    void stopAndEvalRef.current();
  }, [recSeconds, recording]);

  const handleStartRecording = async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setActionError("Microphone recording is unavailable in this browser. Type your answer instead.");
      setMode("type");
      return;
    }
    readAloud?.stopSnippet();
    setActionError(null);
    setMicDenied(false);
    autoStopTriggeredRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickRecorderMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setRecSeconds(0);
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        setRecSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      stopTracksAndTimer();
      const msg = err instanceof Error ? err.message : String(err);
      const name = err instanceof Error ? err.name : "";
      if (
        name === "NotAllowedError" ||
        name === "PermissionDeniedError" ||
        /permission|denied|not allowed/i.test(msg)
      ) {
        setMicDenied(true);
      } else {
        setActionError("Could not access your microphone. You can type your answer below instead.");
      }
    }
  };

  const handleCantSpeakNow = () => {
    handleCancelRecording();
    setMicDenied(false);
    setActionError(null);
    readAloud?.snoozeVoiceCheckpoints();
    setMode("cant-speak");
  };

  const handleSaveNote = async () => {
    if (!promptData || !evaluation || savingNote) return;
    setSavingNote(true);
    try {
      const note = [
        `Teach-Back: ${promptData.question}`,
        `Your answer: ${transcript}`,
        `Feedback: ${evaluation.feedback}`,
        ...(evaluation.missedPoint ? [`Key detail: ${evaluation.missedPoint}`] : []),
      ].join("\n");
      const res = await saveTutorNoteToChapter({
        chapterId,
        quote: checkpoint.excerpt.slice(0, 480) || checkpoint.heading,
        note,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast("Teach-back saved to your chapter notebook.", "success");
      setNoteSaved(true);
      router.refresh();
      window.setTimeout(() => setNoteSaved(false), 2000);
    } finally {
      setSavingNote(false);
    }
  };

  const formatTime = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  const isSpeakingQuestion = readAloud?.speakingSnippetId === qSpeakId;
  const isSpeakingFeedback = readAloud?.speakingSnippetId === fbSpeakId;

  if (loadingPrompt) {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-secondary/40 p-4">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          <Mic className="size-3.5 text-primary" aria-hidden />
          <span>Voice Teach-Back</span>
        </div>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          Preparing your quick teach-back prompt...
        </p>
      </div>
    );
  }

  if (promptError || !promptData) {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-secondary/40 p-4">
        <p role="alert" className="text-sm text-destructive">
          {promptError ?? "Could not prepare voice teach-back right now."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onSwitchToQuiz}>
            <HelpCircle className="size-3.5" aria-hidden />
            Switch to Quiz
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onOpenLiveVoice}>
            <PhoneCall className="size-3.5" aria-hidden />
            Open live voice
          </Button>
        </div>
      </div>
    );
  }

  const verdictMeta = evaluation ? VERDICT_META[evaluation.verdict] : null;

  return (
    <div className="space-y-3 rounded-lg border border-border bg-background/80 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-foreground">
            <Mic className="size-3.5 text-primary" aria-hidden />
            Voice Teach-Back
          </span>
          {checkpoint.heading ? (
            <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              {checkpoint.heading}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {readAloud?.enabled ? (
            <button
              type="button"
              onClick={() => {
                if (isSpeakingQuestion) readAloud.stopSnippet();
                else readAloud.speakSnippet(promptData.question, qSpeakId);
              }}
              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
            >
              {isSpeakingQuestion ? <VolumeX className="size-3" aria-hidden /> : <Volume2 className="size-3" aria-hidden />}
              <span>{isSpeakingQuestion ? "Stop" : "Hear"}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOpenLiveVoice}
            title="Start a full multi-turn live voice conversation instead"
            className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <PhoneCall className="size-3" aria-hidden />
            <span>Live call</span>
          </button>
        </div>
      </div>

      <p className="text-sm font-semibold leading-snug text-foreground">{promptData.question}</p>

      {evaluating ? (
        <div role="status" className="flex items-center gap-2 rounded-md bg-secondary/70 px-3 py-2.5 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          <span>
            {evalPhase === "transcribing"
              ? "Listening and transcribing your explanation..."
              : "Checking your explanation against key concepts..."}
          </span>
        </div>
      ) : evaluation && verdictMeta ? (
        <div className="space-y-2.5">
          <div className={cn("rounded-md border px-3 py-2.5 text-xs", verdictMeta.badgeClass)}>
            <div className="flex items-center gap-1.5 font-bold">
              {verdictMeta.isStrong ? (
                <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden />
              ) : (
                <AlertCircle className="size-4 shrink-0" aria-hidden />
              )}
              <span>{verdictMeta.label}</span>
            </div>
            {transcript ? (
              <blockquote className="mt-1.5 border-l-2 border-border pl-2 text-muted-foreground">
                <strong className="text-foreground">You said:</strong> &ldquo;{transcript}&rdquo;
              </blockquote>
            ) : null}
            <p className="mt-1.5 leading-relaxed text-foreground">{evaluation.feedback}</p>
            {evaluation.missedPoint ? (
              <p className="mt-1.5 rounded bg-background/70 px-2 py-1 text-foreground">
                <strong>Key detail to add:</strong> {evaluation.missedPoint}
              </p>
            ) : null}
            {evaluation.followUpTip ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">{evaluation.followUpTip}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {readAloud?.enabled ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (isSpeakingFeedback) readAloud.stopSnippet();
                  else readAloud.speakSnippet(buildTeachBackFeedbackSpeech(evaluation), fbSpeakId);
                }}
              >
                {isSpeakingFeedback ? <Square aria-hidden /> : <Volume2 aria-hidden />}
                {isSpeakingFeedback ? "Stop" : "Listen"}
              </Button>
            ) : null}
            <Button type="button" variant="ghost" size="sm" disabled={savingNote} onClick={() => void handleSaveNote()}>
              {noteSaved ? <Check aria-hidden /> : <Bookmark aria-hidden />}
              {noteSaved ? "Saved" : "Save note"}
            </Button>
            {onJumpToPassage ? (
              <Button type="button" variant="ghost" size="sm" onClick={onJumpToPassage}>
                <MapPin aria-hidden />
                Show in chapter
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setEvaluation(null);
                setTranscript("");
                setActionError(null);
              }}
            >
              <RotateCcw aria-hidden />
              Try again
            </Button>
          </div>
        </div>
      ) : mode === "speak" ? (
        <div className="space-y-2.5">
          {recording ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={() => void handleStopAndEvaluate()}>
                <Square className="size-3.5" aria-hidden />
                <span>Stop &amp; Check ({formatTime(recSeconds)})</span>
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={handleCancelRecording}>
                Cancel
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={() => void handleStartRecording()}>
                <Mic className="size-3.5" aria-hidden />
                <span>Tap to Speak</span>
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleCantSpeakNow}>
                <MicOff className="size-3.5" aria-hidden />
                <span>Can&apos;t speak now</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  readAloud?.stopSnippet("tb-q-");
                  setMode("type");
                }}
              >
                <Keyboard className="size-3.5" aria-hidden />
                <span>Type instead</span>
              </Button>
            </div>
          )}

          {micDenied ? (
            <div className="space-y-2 rounded-md border border-border bg-secondary/70 p-2.5 text-xs text-foreground">
              <p>Microphone access was blocked in your browser. Enable mic access in site settings, or type your explanation instead.</p>
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => setMode("type")}>
                  <Keyboard className="size-3.5" aria-hidden />
                  Type instead
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={handleCantSpeakNow}>
                  <MicOff className="size-3.5" aria-hidden />
                  Pause voice for 1 hour
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2.5">
          {mode === "cant-speak" ? (
            <p className="rounded-md border border-border bg-secondary/70 px-3 py-2 text-xs text-muted-foreground">
              Voice checkpoints paused for 1 hour (using Quiz instead). Switch to Quiz or type a brief answer below:
            </p>
          ) : null}
          <Textarea
            rows={2}
            maxLength={1600}
            value={typedText}
            onChange={(event) => {
              const next = event.target.value;
              if (next.trim()) readAloud?.stopSnippet("tb-q-");
              setTypedText(next);
            }}
            placeholder="Explain briefly in 1–2 sentences..."
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!typedText.trim()}
              onClick={() => void runEvaluation(typedText)}
            >
              <Sparkles className="size-3.5" aria-hidden />
              <span>Check Answer</span>
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={onSwitchToQuiz}>
              <HelpCircle className="size-3.5" aria-hidden />
              <span>Switch to Quiz</span>
            </Button>
            {mode === "type" ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => setMode("speak")}>
                <Mic className="size-3.5" aria-hidden />
                <span>Use mic instead</span>
              </Button>
            ) : null}
          </div>
        </div>
      )}

      {actionError ? (
        <p role="alert" className="text-xs text-destructive">
          {actionError}
        </p>
      ) : null}
    </div>
  );
}
