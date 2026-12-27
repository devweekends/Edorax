"use client";

import { useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { checkpointPrefetch } from "@/lib/read-aloud/checkpoint-prefetch-cache";
import type { ChapterQuestionStatus } from "@/lib/chapter-question";
import {
  PRACTICE_QUIZ_COUNT,
  allQuestionsAnswered,
  friendlyPracticeQuizError,
  mergeRecentPrompts,
  practiceFocusChips,
  toggleOptionSelection,
  type ConfidenceLevel,
} from "@/lib/practice-quiz";
import type {
  ChapterAskDepth,
  PracticeQuizCheckResponse,
  PracticeQuizGenerateResponse,
  PracticeQuizQuestion,
} from "@/shared/api/chapters";

type SessionState = {
  focus: string;
  questions: PracticeQuizQuestion[];
  answerToken: string | null;
  selections: Record<string, string[]>;
  confidences: Record<string, ConfidenceLevel | undefined>;
  hintSteps: Record<string, number>;
  result: PracticeQuizCheckResponse | null;
  recentPrompts: string[];
};

const EMPTY_SESSION: SessionState = {
  focus: "",
  questions: [],
  answerToken: null,
  selections: {},
  confidences: {},
  hintSteps: {},
  result: null,
  recentPrompts: [],
};

/** Keeps the active practice quiz per chapter while the page stays open. */
const sessionQuizStore = new Map<string, SessionState>();

export function usePracticeQuiz(input: {
  chapterId: string;
  headings: { text: string }[];
  status: ChapterQuestionStatus | null;
  depth?: ChapterAskDepth;
  onQuotaUpdate: (next: { remaining: number; dailyLimit: number }) => void;
  onQuizChecked?: (result: PracticeQuizCheckResponse) => void;
}) {
  const { chapterId, headings, status, depth, onQuotaUpdate, onQuizChecked } = input;
  const [state, setState] = useState<SessionState>(() => sessionQuizStore.get(chapterId) ?? EMPTY_SESSION);
  const [generating, setGenerating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const generatingRef = useRef(false);
  const checkingRef = useRef(false);

  function updateState(updater: (prev: SessionState) => SessionState) {
    setState((prev) => {
      const next = updater(prev);
      sessionQuizStore.set(chapterId, next);
      return next;
    });
  }

  function setFocus(focus: string) {
    updateState((prev) => ({ ...prev, focus }));
  }

  function selectOption(questionId: string, optionId: string, quizType: PracticeQuizQuestion["quizType"]) {
    if (checking || state.result) return;
    updateState((prev) => ({
      ...prev,
      selections: {
        ...prev.selections,
        [questionId]: toggleOptionSelection(prev.selections[questionId] ?? [], optionId, quizType),
      },
    }));
  }

  function setConfidence(questionId: string, level: ConfidenceLevel) {
    if (checking || state.result) return;
    updateState((prev) => ({
      ...prev,
      confidences: {
        ...prev.confidences,
        [questionId]: prev.confidences[questionId] === level ? undefined : level,
      },
    }));
  }

  function revealNextHint(questionId: string) {
    if (checking || state.result) return;
    updateState((prev) => ({
      ...prev,
      hintSteps: {
        ...prev.hintSteps,
        [questionId]: (prev.hintSteps[questionId] ?? 0) + 1,
      },
    }));
  }

  function resetAnswers() {
    requestSeqRef.current++;
    checkingRef.current = false;
    setChecking(false);
    setError(null);
    updateState((prev) => ({ ...prev, selections: {}, confidences: {}, hintSteps: {}, result: null }));
  }

  async function generate(overrideFocus?: string, overrideCount?: number) {
    if (!status || generatingRef.current || checkingRef.current) return;
    const focusText = (overrideFocus !== undefined ? overrideFocus : state.focus).trim();
    const count = Math.min(5, Math.max(1, overrideCount ?? PRACTICE_QUIZ_COUNT));
    const prefetched = checkpointPrefetch.consumePrefetchedQuiz({
      chapterId,
      focus: focusText,
      count,
      depth,
    });
    if (!prefetched && status.remaining <= 0) return;
    const seq = ++requestSeqRef.current;
    generatingRef.current = true;
    if (overrideFocus !== undefined) {
      updateState((prev) => ({
        ...prev,
        focus: overrideFocus,
        questions: [],
        answerToken: null,
        selections: {},
        confidences: {},
        hintSteps: {},
        result: null,
      }));
    }
    setGenerating(true);
    setError(null);
    try {
      const data = await (
        prefetched ??
        apiFetch<PracticeQuizGenerateResponse>(`/api/v1/chapters/${chapterId}/practice-quiz`, {
          method: "POST",
          json: {
            count,
            ...(focusText ? { focus: focusText } : {}),
            ...(depth && depth !== "standard" ? { depth } : {}),
            ...(state.recentPrompts.length > 0 ? { excludePrompts: state.recentPrompts } : {}),
          },
        })
      );
      if (requestSeqRef.current !== seq) return;
      onQuotaUpdate({ remaining: data.remaining, dailyLimit: data.dailyLimit });
      updateState((prev) => ({
        ...prev,
        questions: data.questions,
        answerToken: data.answerToken,
        selections: {},
        confidences: {},
        hintSteps: {},
        result: null,
        recentPrompts: mergeRecentPrompts(prev.recentPrompts, data.questions),
      }));
    } catch (caught) {
      if (requestSeqRef.current !== seq) return;
      setError(friendlyPracticeQuizError(caught));
    } finally {
      generatingRef.current = false;
      setGenerating(false);
    }
  }

  async function checkAnswers() {
    if (
      !state.answerToken ||
      checkingRef.current ||
      generatingRef.current ||
      !allQuestionsAnswered(state.questions, state.selections)
    ) {
      return;
    }
    const seq = ++requestSeqRef.current;
    checkingRef.current = true;
    setChecking(true);
    setError(null);
    try {
      const data = await apiFetch<PracticeQuizCheckResponse>(`/api/v1/chapters/${chapterId}/practice-quiz/check`, {
        method: "POST",
        json: {
          answerToken: state.answerToken,
          answers: state.questions.map((q) => ({ id: q.id, selected: state.selections[q.id] ?? [] })),
        },
      });
      if (requestSeqRef.current !== seq) return;
      updateState((prev) => ({ ...prev, result: data }));
      onQuizChecked?.(data);
    } catch (caught) {
      if (requestSeqRef.current !== seq) return;
      setError(friendlyPracticeQuizError(caught));
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }

  const outOfQuestions = (status?.remaining ?? 0) <= 0;
  const focusChips = practiceFocusChips(headings);
  const canCheck = !checking && !generating && !state.result && allQuestionsAnswered(state.questions, state.selections);

  return {
    focus: state.focus,
    setFocus,
    focusChips,
    questions: state.questions,
    answerToken: state.answerToken,
    selections: state.selections,
    confidences: state.confidences,
    hintSteps: state.hintSteps,
    result: state.result,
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
  };
}

export type PracticeQuizState = ReturnType<typeof usePracticeQuiz>;
