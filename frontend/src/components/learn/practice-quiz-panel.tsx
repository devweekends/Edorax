"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Lightbulb,
  Loader2,
  MapPin,
  RefreshCw,
  Sparkles,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import { Button } from "@/components/ui/button";
import { remainingLabel } from "@/lib/chapter-question";
import {
  PRACTICE_FOCUS_MAX,
  PRACTICE_QUIZ_COUNT,
  evaluateConfidenceFeedback,
  type ConfidenceLevel,
} from "@/lib/practice-quiz";
import { buildQuotedQuestion } from "@/lib/read-aloud/prompts";
import {
  buildPracticeQuizFeedbackSpeech,
  buildPracticeQuizQuestionSpeech,
  buildPracticeQuizSummarySpeech,
} from "@/lib/read-aloud/teacher-voice-script";
import { cn } from "@/lib/utils";

const MAX_SPOKEN_QUIZ_KEYS = 120;
const QUIZ_AUTO_SPEAK_DEBOUNCE_MS = 280;
const spokenQuizAudioKeys = new Set<string>();

function markQuizAudioSpoken(key: string): void {
  if (spokenQuizAudioKeys.has(key)) {
    spokenQuizAudioKeys.delete(key);
  } else if (spokenQuizAudioKeys.size >= MAX_SPOKEN_QUIZ_KEYS) {
    const oldest = spokenQuizAudioKeys.values().next().value;
    if (oldest !== undefined) spokenQuizAudioKeys.delete(oldest);
  }
  spokenQuizAudioKeys.add(key);
}

const CONFIDENCE_OPTIONS: ReadonlyArray<{ id: ConfidenceLevel; label: string }> = [
  { id: "guess", label: "Guessing" },
  { id: "unsure", label: "Pretty sure" },
  { id: "certain", label: "Certain" },
];

export function PracticeQuizPanel({
  hideGenerator = false,
  hideDisclaimer = false,
  stepped = false,
  onContinueToWrapUp,
  onAskWhy,
  onCompareVisually,
}: {
  hideGenerator?: boolean;
  hideDisclaimer?: boolean;
  stepped?: boolean;
  onContinueToWrapUp?: () => void;
  onAskWhy?: (prompt: string) => void;
  onCompareVisually?: (focus: string) => void;
} = {}) {
  const { ask, practiceQuiz, personalization, sendAsk, triggerDiagram } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  const readAloudRef = useRef(readAloud);
  useEffect(() => {
    readAloudRef.current = readAloud;
  }, [readAloud]);
  const focusId = useId();
  const [stepState, setStepState] = useState<{ sig: string; idx: number }>({ sig: "", idx: 0 });
  const lastRecordedResultKeyRef = useRef<string>("");
  const { status } = ask;

  const {
    focus,
    setFocus,
    focusChips,
    questions,
    answerToken,
    selections,
    confidences,
    hintSteps,
    result,
    generating,
    checking,
    error,
    outOfQuestions,
    canCheck,
    selectOption,
    setConfidence,
    revealNextHint,
    generate,
    checkAnswers,
    resetAnswers,
  } = practiceQuiz;

  const quizSignature = questions.map((q) => q.id).join("-");
  const rawStepIdx = stepState.sig === quizSignature ? stepState.idx : 0;
  const activeStepIdx = questions.length > 0 ? Math.min(questions.length - 1, Math.max(0, rawStepIdx)) : 0;
  const setActiveStepIdx = (updater: number | ((prev: number) => number)) => {
    setStepState((curr) => {
      const base = curr.sig === quizSignature ? curr.idx : 0;
      const nextRaw = typeof updater === "function" ? updater(base) : updater;
      const next = questions.length > 0 ? Math.min(questions.length - 1, Math.max(0, nextRaw)) : 0;
      return { sig: quizSignature, idx: next };
    });
  };
  const quizSpeechIdentity = answerToken ?? quizSignature;

  // Stop any active quiz voice if the learner navigates away, closes the modal, or closes the sidebar.
  useEffect(() => {
    return () => {
      readAloudRef.current?.stopSnippet("pq-");
    };
  }, []);

  // Debounced auto-speak of the currently visible unanswered quiz question when Auto-read is on.
  useEffect(() => {
    if (
      !readAloud?.enabled ||
      !readAloud.settings.autoSpeakAnswers ||
      generating ||
      checking ||
      result
    ) {
      return;
    }
    const targetIdx = stepped && questions.length > 1 ? activeStepIdx : 0;
    const targetQuestion = questions[targetIdx];
    if (!targetQuestion) return;
    if ((selections[targetQuestion.id]?.length ?? 0) > 0) return;
    const quizKey = `${quizSpeechIdentity}:q:${targetQuestion.id}`;
    if (spokenQuizAudioKeys.has(quizKey)) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      markQuizAudioSpoken(quizKey);
      readAloud.speakSnippet(
        buildPracticeQuizQuestionSpeech(
          targetQuestion,
          targetIdx,
          questions.length,
          targetIdx === 0,
          focus || undefined
        ),
        `pq-q-${targetQuestion.id}`
      );
    }, QUIZ_AUTO_SPEAK_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeStepIdx,
    checking,
    focus,
    generating,
    questions,
    quizSpeechIdentity,
    readAloud,
    result,
    selections,
    stepped,
  ]);

  // Auto-speak feedback/score once when Practice Quiz grading finishes and Auto-read is on.
  useEffect(() => {
    if (!readAloud?.enabled || !readAloud.settings.autoSpeakAnswers || !result || checking || generating) return;
    const resKey = `${quizSpeechIdentity}:result`;
    if (spokenQuizAudioKeys.has(resKey)) return;
    markQuizAudioSpoken(resKey);
    const speech = buildPracticeQuizSummarySpeech(
      result.score,
      result.maxScore,
      questions,
      result.results
    );
    const targetSnippetId =
      result.maxScore === 1 && questions[0] ? `pq-fb-${questions[0].id}` : "pq-summary";
    readAloud.speakSnippet(speech, targetSnippetId);
  }, [checking, generating, questions, quizSpeechIdentity, readAloud, result]);

  // Record Practice Quiz outcomes + confidence calibration into learner mastery automatically.
  useEffect(() => {
    if (!result) return;
    const recKey = `${result.score}/${result.maxScore}:${result.results
      .map((r) => `${r.id}:${r.isCorrect ? 1 : 0}`)
      .join(",")}`;
    if (recKey === lastRecordedResultKeyRef.current) return;
    lastRecordedResultKeyRef.current = recKey;

    const byId = new Map(questions.map((q) => [q.id, q]));
    for (const itemResult of result.results) {
      const q = byId.get(itemResult.id);
      if (!q) continue;
      personalization.recordOutcome({
        topic: itemResult.sourceHeading || focus || "Chapter quiz",
        correct: itemResult.isCorrect,
        confidence: confidences[q.id],
        ...(!itemResult.isCorrect && itemResult.explanation
          ? { misconception: itemResult.explanation }
          : {}),
      });
    }
  }, [confidences, focus, personalization, questions, result]);

  if (!status) return null;

  const handleSelectOption = (
    questionId: string,
    optionId: string,
    quizType: (typeof questions)[number]["quizType"]
  ) => {
    readAloud?.stopSnippet("pq-q-");
    selectOption(questionId, optionId, quizType);
  };

  const handleCheckAnswers = () => {
    readAloud?.stopSnippet("pq-");
    void checkAnswers();
  };

  const handleResetAnswers = () => {
    readAloud?.stopSnippet("pq-");
    spokenQuizAudioKeys.delete(`${quizSpeechIdentity}:result`);
    setActiveStepIdx(0);
    resetAnswers();
  };

  const resultById = new Map((result?.results ?? []).map((item) => [item.id, item]));

  const renderQuestionCard = (question: (typeof questions)[number], qIndex: number) => {
    const picked = new Set(selections[question.id] ?? []);
    const itemResult = resultById.get(question.id);
    const correctSet = new Set(itemResult?.correctOptionIds ?? []);
    const confidence = confidences[question.id];
    const hints = question.hints ?? [];
    const shownHintsCount = hintSteps[question.id] ?? 0;
    const calibration = itemResult
      ? evaluateConfidenceFeedback(itemResult.isCorrect, confidence)
      : null;

    const wrongPickLabel =
      itemResult && !itemResult.isCorrect
        ? question.options
            .filter((o) => picked.has(o.id) && !correctSet.has(o.id))
            .map((o) => o.label)
            .join(", ")
        : "";
    const rightLabels = itemResult
      ? question.options
          .filter((o) => correctSet.has(o.id))
          .map((o) => o.label)
          .join(", ")
      : "";

    const qSpeakId = `pq-q-${question.id}`;
    const fbSpeakId = `pq-fb-${question.id}`;
    const isSpeakingQuestion = readAloud?.speakingSnippetId === qSpeakId;
    const isSpeakingFeedback = readAloud?.speakingSnippetId === fbSpeakId;

    return (
      <div
        key={question.id}
        className="space-y-2.5 rounded-lg border border-border bg-background/60 p-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-semibold leading-snug text-foreground">
              {qIndex + 1}. {question.prompt}
            </p>
            {question.quizType === "multiple" ? (
              <p className="text-xs text-muted-foreground">Select all that apply</p>
            ) : null}
          </div>
          {readAloud?.enabled && !itemResult ? (
            <button
              type="button"
              onClick={() => {
                if (isSpeakingQuestion) readAloud.stopSnippet();
                else
                  readAloud.speakSnippet(
                    buildPracticeQuizQuestionSpeech(
                      question,
                      qIndex,
                      questions.length,
                      qIndex === 0,
                      focus || undefined
                    ),
                    qSpeakId
                  );
              }}
              title={isSpeakingQuestion ? "Stop reading question" : "Listen to question"}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
            >
              {isSpeakingQuestion ? (
                <VolumeX className="size-3" aria-hidden />
              ) : (
                <Volume2 className="size-3" aria-hidden />
              )}
              <span>{isSpeakingQuestion ? "Stop" : "Listen"}</span>
            </button>
          ) : null}
        </div>

        {!itemResult ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Confidence:</span>
            {CONFIDENCE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setConfidence(question.id, opt.id)}
                aria-pressed={confidence === opt.id}
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors",
                  confidence === opt.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : null}

        {hints.length > 0 && !itemResult ? (
          <div className="space-y-1.5">
            {hints.slice(0, shownHintsCount).map((hintText, hIdx) => (
              <p
                key={hIdx}
                className="rounded-md border border-border bg-secondary/60 px-2.5 py-1.5 text-xs text-foreground"
              >
                <span className="font-semibold">Hint {hIdx + 1}:</span> {hintText}
              </p>
            ))}
            {shownHintsCount < hints.length ? (
              <button
                type="button"
                onClick={() => revealNextHint(question.id)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                <Lightbulb className="size-3.5" aria-hidden />
                <span>
                  {shownHintsCount === 0
                    ? `Show hint${hints.length > 1 ? ` (1/${hints.length})` : ""}`
                    : `Closer clue (${shownHintsCount + 1}/${hints.length})`}
                </span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div
          role={question.quizType === "multiple" ? "group" : "radiogroup"}
          aria-label={`Question ${qIndex + 1} options`}
          className="space-y-2"
        >
          {question.options.map((option, optIndex) => {
            const isSelected = picked.has(option.id);
            const isCorrectOption = itemResult ? correctSet.has(option.id) : false;
            const isWrongPick = itemResult ? isSelected && !isCorrectOption : false;
            const letter = String.fromCharCode(65 + optIndex);

            return (
              <button
                key={option.id}
                type="button"
                role={question.quizType === "multiple" ? "checkbox" : "radio"}
                aria-checked={isSelected}
                disabled={Boolean(itemResult) || checking}
                onClick={() => handleSelectOption(question.id, option.id, question.quizType)}
                className={cn(
                  "flex min-h-10 w-full items-start gap-2.5 rounded-md border px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-yellow",
                  !itemResult && isSelected && "border-primary bg-primary/10 font-medium text-foreground",
                  !itemResult && !isSelected && "border-border bg-card text-foreground hover:bg-accent",
                  isCorrectOption && "border-ok bg-ok-soft text-foreground",
                  isWrongPick && "border-destructive/60 bg-destructive/10 text-foreground"
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 grid size-5 shrink-0 place-items-center rounded text-xs font-bold",
                    isCorrectOption
                      ? "bg-ok text-white"
                      : isWrongPick
                        ? "bg-destructive text-white"
                        : isSelected
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                  )}
                >
                  {letter}
                </span>
                <span className="min-w-0 flex-1 leading-snug">{option.label}</span>
                {isCorrectOption ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Correct option" />
                ) : isWrongPick ? (
                  <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Incorrect pick" />
                ) : null}
              </button>
            );
          })}
        </div>

        {itemResult ? (
          <div className="space-y-2">
            {calibration ? (
              <div
                className={cn(
                  "rounded-md border px-2.5 py-1.5 text-xs",
                  calibration.tone === "ok"
                    ? "border-ok/40 bg-ok-soft/60 text-foreground"
                    : calibration.tone === "warn"
                      ? "border-amber-500/40 bg-amber-500/10 text-foreground"
                      : "border-border bg-secondary/60 text-foreground"
                )}
              >
                <span className="font-semibold">{calibration.label}: </span>
                <span className="text-muted-foreground">{calibration.note}</span>
              </div>
            ) : null}

            <p
              className={cn(
                "rounded-md px-3 py-2 text-xs leading-relaxed",
                itemResult.isCorrect ? "bg-ok-soft text-foreground" : "bg-secondary text-foreground"
              )}
            >
              <span className="font-semibold">{itemResult.isCorrect ? "Correct: " : "Explanation: "}</span>
              {itemResult.explanation}
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              {readAloud?.enabled ? (
                <button
                  type="button"
                  onClick={() => {
                    if (isSpeakingFeedback) readAloud.stopSnippet();
                    else
                      readAloud.speakSnippet(
                        buildPracticeQuizFeedbackSpeech(question, itemResult),
                        fbSpeakId
                      );
                  }}
                  className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
                >
                  {isSpeakingFeedback ? (
                    <VolumeX className="size-3" aria-hidden />
                  ) : (
                    <Volume2 className="size-3" aria-hidden />
                  )}
                  <span>{isSpeakingFeedback ? "Stop" : "Listen"}</span>
                </button>
              ) : null}
              <button
                type="button"
                disabled={status.remaining <= 0 || ask.asking}
                onClick={() => {
                  const prefix = wrongPickLabel
                    ? `Explain why "${rightLabels}" is right and why "${wrongPickLabel}" is misleading for: `
                    : `Explain deeper why "${rightLabels}" is the right answer to: `;
                  const prompt = buildQuotedQuestion(prefix, question.prompt);
                  if (onAskWhy) onAskWhy(prompt);
                  else void sendAsk(prompt, { style: "direct" });
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50",
                  itemResult.isCorrect
                    ? "border-border bg-card text-foreground hover:bg-muted"
                    : "border-primary bg-primary/10 text-foreground hover:bg-primary/20"
                )}
              >
                <Sparkles className="size-3" aria-hidden />
                Ask Tutor why
              </button>

              {!itemResult.isCorrect && wrongPickLabel ? (
                <button
                  type="button"
                  disabled={status.remaining <= 0}
                  onClick={() => {
                    const focusText = `Compare "${wrongPickLabel}" versus "${rightLabels}" for: ${question.prompt}`;
                    if (onCompareVisually) onCompareVisually(focusText);
                    else void triggerDiagram({ kind: "comparison", focus: focusText });
                  }}
                  className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                >
                  <GitBranch className="size-3" aria-hidden />
                  Compare visually
                </button>
              ) : null}

              {itemResult.sourceHeading && readAloud ? (
                <button
                  type="button"
                  onClick={() => readAloud.jumpToHeading(itemResult.sourceHeading!)}
                  className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
                >
                  <MapPin className="size-3" aria-hidden />
                  Jump to {itemResult.sourceHeading}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {!hideDisclaimer ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-secondary/70 px-3 py-2 text-xs text-muted-foreground">
          <span>Practice only · does not affect chapter progress or XP</span>
        </div>
      ) : null}

      {!hideGenerator && focusChips.length > 0 && questions.length === 0 && !generating ? (
        <div role="group" aria-label="Suggested quiz topics" className="flex flex-wrap gap-2">
          {focusChips.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={generating || outOfQuestions}
              onClick={() => void generate(chip)}
              className="min-h-10 rounded-full border border-border bg-secondary px-3.5 py-1.5 text-left text-xs font-medium text-secondary-foreground outline-none transition-colors hover:bg-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-yellow disabled:pointer-events-none disabled:opacity-50"
            >
              Quiz on: {chip}
            </button>
          ))}
        </div>
      ) : null}

      {!hideGenerator && questions.length === 0 ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void generate();
          }}
          className="space-y-2.5"
        >
          <label htmlFor={focusId} className="sr-only">
            Optional quiz topic or difficulty focus
          </label>
          <input
            id={focusId}
            type="text"
            value={focus}
            maxLength={PRACTICE_FOCUS_MAX}
            onChange={(event) => setFocus(event.target.value)}
            disabled={generating || checking || outOfQuestions}
            placeholder="Optional focus (e.g. edge cases, caching, harder)"
            className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-yellow disabled:opacity-50"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-muted-foreground">{remainingLabel(status.remaining, status.dailyLimit)}</p>
            <Button type="submit" disabled={generating || checking || outOfQuestions} aria-busy={generating} className="w-full sm:w-auto">
              {generating ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
              {generating ? "Writing questions..." : `Quiz me (${PRACTICE_QUIZ_COUNT})`}
            </Button>
          </div>
        </form>
      ) : !(hideGenerator && hideDisclaimer) ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-muted-foreground">{remainingLabel(status.remaining, status.dailyLimit)}</p>
          {generating ? (
            <span role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              Writing questions...
            </span>
          ) : null}
        </div>
      ) : generating ? (
        <span role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
          Writing questions...
        </span>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {stepped && questions.length > 1 ? (
        <SteppedQuizView
          questions={questions}
          stepIdx={activeStepIdx}
          onStepChange={(nextIdx) => {
            readAloud?.stopSnippet("pq-");
            setActiveStepIdx(nextIdx);
          }}
          selections={selections}
          result={result}
          resultById={resultById}
          generating={generating}
          checking={checking}
          canCheck={canCheck}
          renderQuestionCard={renderQuestionCard}
          onCheck={handleCheckAnswers}
          onReset={handleResetAnswers}
          onContinueToWrapUp={onContinueToWrapUp}
        />
      ) : (
        <>
          {result ? (
            <div
              role="status"
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-sm font-semibold",
                result.score === result.maxScore
                  ? "border-ok bg-ok-soft text-ok"
                  : "border-border bg-secondary text-foreground"
              )}
            >
              <span>
                Score: {result.score} / {result.maxScore}
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={handleResetAnswers} disabled={generating}>
                  <RefreshCw className="size-3.5" aria-hidden />
                  Try again
                </Button>
              </div>
            </div>
          ) : null}

          {questions.length > 0 ? (
            <div className="space-y-4">
              {questions.map((question, qIndex) => renderQuestionCard(question, qIndex))}
            </div>
          ) : null}

          {questions.length > 0 && !result ? (
            <Button type="button" onClick={handleCheckAnswers} disabled={!canCheck} aria-busy={checking} className="w-full">
              {checking ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {checking ? "Checking..." : "Check answers"}
            </Button>
          ) : null}

          {result && onContinueToWrapUp ? (
            <Button type="button" onClick={onContinueToWrapUp} className="w-full">
              Continue to wrap-up
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          ) : null}
        </>
      )}

      {!hideDisclaimer ? (
        <p className="border-t border-border pt-3 text-[13px] text-muted-foreground">
          Practice questions come from AI and can be wrong. Check the chapter.
        </p>
      ) : null}
    </div>
  );
}

function SteppedQuizView({
  questions,
  stepIdx,
  onStepChange,
  selections,
  result,
  resultById,
  generating,
  checking,
  canCheck,
  renderQuestionCard,
  onCheck,
  onReset,
  onContinueToWrapUp,
}: {
  questions: Array<{ id: string }>;
  stepIdx: number;
  onStepChange: (nextIdx: number) => void;
  selections: Record<string, string[]>;
  result: { score: number; maxScore: number } | null;
  resultById: Map<string, { isCorrect: boolean }>;
  generating: boolean;
  checking: boolean;
  canCheck: boolean;
  renderQuestionCard: (question: never, index: number) => React.ReactNode;
  onCheck: () => void;
  onReset: () => void;
  onContinueToWrapUp?: () => void;
}) {
  const clampedIdx = Math.min(questions.length - 1, Math.max(0, stepIdx));
  const currentQ = questions[clampedIdx]!;
  const currentHasPick = (selections[currentQ.id]?.length ?? 0) > 0;
  const isLast = clampedIdx === questions.length - 1;

  return (
    <div className="space-y-3">
      {!result ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">
              Question {clampedIdx + 1} of {questions.length}
            </span>
            <span className="text-muted-foreground">
              {questions.filter((q) => (selections[q.id]?.length ?? 0) > 0).length}/{questions.length} answered
            </span>
          </div>
          <div className="flex gap-1.5" aria-hidden>
            {questions.map((q, idx) => {
              const answered = (selections[q.id]?.length ?? 0) > 0;
              return (
                <div
                  key={q.id}
                  className={cn(
                    "h-1.5 flex-1 rounded-full transition-colors",
                    idx === clampedIdx
                      ? "bg-primary"
                      : answered
                        ? "bg-primary/45"
                        : "bg-muted"
                  )}
                />
              );
            })}
          </div>
        </div>
      ) : (
        <div
          role="status"
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold",
            result.score === result.maxScore
              ? "border-ok bg-ok-soft text-ok"
              : "border-border bg-secondary text-foreground"
          )}
        >
          <span>
            Score: {result.score} / {result.maxScore}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {questions.map((q, idx) => {
              const item = resultById.get(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onStepChange(idx)}
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors",
                    idx === clampedIdx
                      ? "border-primary bg-card text-foreground"
                      : "border-transparent bg-background/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  Q{idx + 1} {item?.isCorrect ? "✓" : "✗"}
                </button>
              );
            })}
            <Button type="button" variant="ghost" size="xs" onClick={onReset} disabled={generating} className="h-7 px-2 text-xs">
              <RefreshCw className="size-3" aria-hidden />
              Retry
            </Button>
          </div>
        </div>
      )}

      {renderQuestionCard(currentQ as never, clampedIdx)}

      {!result ? (
        <div className="flex items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={clampedIdx === 0 || checking}
            onClick={() => onStepChange(Math.max(0, clampedIdx - 1))}
          >
            <ArrowLeft className="size-4" aria-hidden />
            Previous
          </Button>
          {isLast ? (
            <Button type="button" size="sm" onClick={onCheck} disabled={!canCheck} aria-busy={checking}>
              {checking ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {checking ? "Checking..." : "Check answers"}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={!currentHasPick}
              onClick={() => onStepChange(Math.min(questions.length - 1, clampedIdx + 1))}
            >
              Next question
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          )}
        </div>
      ) : onContinueToWrapUp ? (
        <Button type="button" onClick={onContinueToWrapUp} className="w-full">
          Continue to wrap-up
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}
