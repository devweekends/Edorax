"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isAskable, type QaTurn } from "@/lib/chapter-question";
import { PRACTICE_QUIZ_COUNT } from "@/lib/practice-quiz";
import { checkpointPrefetch } from "@/lib/read-aloud/checkpoint-prefetch-cache";
import type { GuidedCheckpointInfo } from "@/lib/read-aloud/types";
import {
  extractCompletedQaTurns,
  parseSavedChats,
  removeTimelineItem,
  savedChatToTimeline,
  seedTimelineFromHistory,
  upsertSavedChat,
  upsertSingletonCard,
  upsertStreamingQa,
  upsertTeachBackCard,
  type SavedTutorChat,
  type TutorTimelineItem,
  type TutorView,
} from "@/lib/tutor-timeline";
import { useBrowserStorage } from "@/lib/use-browser-storage";
import { useChapterAsk, type ChapterAsk } from "@/lib/use-chapter-ask";
import { useChapterDiagram, type ChapterDiagramState } from "@/lib/use-chapter-diagram";
import { usePracticeQuiz, type PracticeQuizState } from "@/lib/use-practice-quiz";
import {
  useTutorPersonalization,
  type TutorPersonalizationState,
} from "@/lib/use-tutor-personalization";
import type {
  ChapterAskDepth,
  ChapterAskStyle,
  ChapterDiagramRequestKind,
  ChapterTeachBackVerdict,
} from "@/shared/api/chapters";
import { displayTutorQuestion } from "@/lib/read-aloud/prompts";

export type VoiceStudyMode = "learn-new" | "recall";

export type TutorSessionStats = {
  quizAnswered: number;
  quizCorrect: number;
  teachBackCount: number;
  teachBackStrong: number;
};

export type ChapterFlowControls = {
  courseSlug: string;
  recap?: { checks: string; open: string; next: string };
  chapterComplete: boolean;
  canMarkComplete: boolean;
  reflectionPending: boolean;
  checkpointsCompleted: number;
  checkpointsTotal: number;
  courseCompleted: number;
  courseTotal: number;
  nextHref?: string;
  nextTitle?: string;
  nextLocked: boolean;
  canRateCourse: boolean;
  myCourseRating: { rating: number; review: string | null } | null;
  studySessionSeconds: number;
  studyChapterTotalSeconds: number;
  markingComplete: boolean;
  markComplete: (opts?: { openCelebrationModal?: boolean }) => Promise<boolean>;
  replayCelebration: () => void;
  openCourseRating: () => void;
  openLessonFeedback: () => void;
};

const EMPTY_SESSION_STATS: TutorSessionStats = {
  quizAnswered: 0,
  quizCorrect: 0,
  teachBackCount: 0,
  teachBackStrong: 0,
};

const sessionStatsStore = new Map<string, TutorSessionStats>();
const sessionTimelineStore = new Map<string, TutorTimelineItem[]>();
const sessionActiveChatIdStore = new Map<string, string>();

type AskChapterValue = {
  chapterId: string;
  ask: ChapterAsk;
  practiceQuiz: PracticeQuizState;
  diagram: ChapterDiagramState;
  personalization: TutorPersonalizationState;
  sessionStats: TutorSessionStats;
  recordTeachBackResult: (verdict: ChapterTeachBackVerdict) => void;
  chapterFlow: ChapterFlowControls | null;
  view: TutorView;
  setView: (view: TutorView) => void;
  toggleHistory: () => void;
  toggleCall: () => void;
  toggleSettings: () => void;
  savedChats: SavedTutorChat[];
  activeChatId: string;
  startNewChat: () => void;
  selectSavedChat: (chatId: string) => void;
  deleteSavedChat: (chatId: string) => void;
  clearAllHistory: () => void;
  timeline: TutorTimelineItem[];
  dismissTimelineItem: (id: string) => void;
  clearTimeline: () => void;
  sendAsk: (
    text: string,
    options?: { style?: ChapterAskStyle; depth?: ChapterAskDepth; previous?: QaTurn | null }
  ) => Promise<void>;
  triggerQuiz: (focus?: string, count?: number) => Promise<void>;
  triggerDiagram: (opts?: {
    kind?: ChapterDiagramRequestKind;
    focus?: string;
    depth?: ChapterAskDepth;
  }) => Promise<void>;
  triggerTeachBack: (checkpoint: GuidedCheckpointInfo) => void;
  openLiveCall: (opts?: { mode?: VoiceStudyMode; topic?: string | null }) => void;
  voiceMode: VoiceStudyMode;
  setVoiceMode: (mode: VoiceStudyMode) => void;
  voiceTopic: string | null;
  setVoiceTopic: (topic: string | null) => void;
  windowOpen: boolean;
  /** Opens the floating window. The element that asked gets focus back when the window closes. */
  openWindow: (opener?: HTMLElement | null) => void;
  closeWindow: () => void;
  /** Closes the window and hands the learner to the mentor dialog. */
  askMentor: () => void;
  /** Element to focus after the window closes, or null when focus should stay where the next step put it. */
  takeOpener: () => HTMLElement | null;
};

const AskChapterContext = createContext<AskChapterValue | null>(null);

/**
 * Holds the unified AI Tutor state for one chapter (chronological timeline of Q&A, Quiz,
 * Diagram, Teach-Back, plus Live Call and Settings view state) shared across sidebar,
 * mobile sheet, checkpoint modal, and inline chapter card.
 */
export function AskChapterProvider({
  chapterId,
  headings,
  enabled,
  onAskMentor,
  chapterFlow = null,
  children,
}: {
  chapterId: string;
  headings: { text: string }[];
  /** False on quiz chapters: no question is fetched and nothing shows. */
  enabled: boolean;
  onAskMentor: () => void;
  chapterFlow?: ChapterFlowControls | null;
  children: ReactNode;
}) {
  const ask = useChapterAsk(chapterId, headings, enabled);
  const { setStatus } = ask;
  const onQuotaUpdate = useCallback(
    (next: { remaining: number; dailyLimit: number }) => {
      setStatus((current) =>
        current ? { ...current, remaining: next.remaining, dailyLimit: next.dailyLimit } : current
      );
    },
    [setStatus]
  );
  const [sessionStats, setSessionStats] = useState<TutorSessionStats>(
    () => sessionStatsStore.get(chapterId) ?? EMPTY_SESSION_STATS
  );
  const recordQuizChecked = useCallback(
    (result: { score: number; maxScore: number }) => {
      setSessionStats((prev) => {
        const next: TutorSessionStats = {
          ...prev,
          quizAnswered: prev.quizAnswered + result.maxScore,
          quizCorrect: prev.quizCorrect + result.score,
        };
        sessionStatsStore.set(chapterId, next);
        return next;
      });
    },
    [chapterId]
  );
  const recordTeachBackResult = useCallback(
    (verdict: ChapterTeachBackVerdict) => {
      setSessionStats((prev) => {
        const next: TutorSessionStats = {
          ...prev,
          teachBackCount: prev.teachBackCount + 1,
          teachBackStrong: prev.teachBackStrong + (verdict === "strong" ? 1 : 0),
        };
        sessionStatsStore.set(chapterId, next);
        return next;
      });
    },
    [chapterId]
  );
  const practiceQuiz = usePracticeQuiz({
    chapterId,
    headings,
    status: ask.status,
    depth: ask.depth,
    onQuotaUpdate,
    onQuizChecked: recordQuizChecked,
  });
  const diagram = useChapterDiagram({
    chapterId,
    status: ask.status,
    depth: ask.depth,
    onQuotaUpdate,
  });
  const personalization = useTutorPersonalization(enabled && ask.available);
  const { seedDefaultDepth } = ask;
  const recommendedDepth = personalization.data?.inferredSignals?.recommendedDepth;
  useEffect(() => {
    seedDefaultDepth(recommendedDepth ?? null);
  }, [recommendedDepth, seedDefaultDepth]);

  const [savedChatsRaw, setSavedChatsRaw] = useBrowserStorage(
    `edorax:tutor:chats:${chapterId}`,
    "[]"
  );
  const savedChats = useMemo(() => parseSavedChats(savedChatsRaw), [savedChatsRaw]);
  const [activeChatId, setActiveChatId] = useState<string | null>(
    () => sessionActiveChatIdStore.get(chapterId) ?? null
  );
  const [sessionTimeline, setSessionTimeline] = useState<TutorTimelineItem[] | null>(
    () => sessionTimelineStore.get(chapterId) ?? null
  );
  const effectiveActiveChatId = activeChatId ?? savedChats[0]?.id ?? `chat-${chapterId}-current`;
  const activeSavedChat = useMemo(
    () => savedChats.find((chat) => chat.id === effectiveActiveChatId) ?? null,
    [savedChats, effectiveActiveChatId]
  );
  const timeline = useMemo(
    () =>
      sessionTimeline ??
      (activeSavedChat ? savedChatToTimeline(activeSavedChat) : seedTimelineFromHistory(ask.history)),
    [sessionTimeline, activeSavedChat, ask.history]
  );

  const [view, setView] = useState<TutorView>("chat");
  const [voiceMode, setVoiceMode] = useState<VoiceStudyMode>("learn-new");
  const [voiceTopic, setVoiceTopic] = useState<string | null>(null);
  const [windowOpen, setWindowOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const activeQaIdRef = useRef<string | null>(null);

  const askRef = useRef(ask);
  const quizRef = useRef(practiceQuiz);
  const diagramRef = useRef(diagram);
  const savedChatsRef = useRef(savedChats);
  const activeChatIdRef = useRef(effectiveActiveChatId);
  const activeSavedChatRef = useRef(activeSavedChat);
  const timelineRef = useRef(timeline);
  useEffect(() => {
    askRef.current = ask;
    quizRef.current = practiceQuiz;
    diagramRef.current = diagram;
    savedChatsRef.current = savedChats;
    activeChatIdRef.current = effectiveActiveChatId;
    activeSavedChatRef.current = activeSavedChat;
    timelineRef.current = timeline;
  }, [ask, practiceQuiz, diagram, savedChats, effectiveActiveChatId, activeSavedChat, timeline]);

  const updateTimeline = useCallback(
    (updater: (prev: TutorTimelineItem[]) => TutorTimelineItem[]) => {
      setSessionTimeline((prev) => {
        const base =
          prev ??
          (activeSavedChatRef.current
            ? savedChatToTimeline(activeSavedChatRef.current)
            : seedTimelineFromHistory(askRef.current.history));
        const next = updater(base);
        sessionTimelineStore.set(chapterId, next);
        return next;
      });
    },
    [chapterId]
  );

  const persistChatSnapshot = useCallback(
    (chatId: string, items: TutorTimelineItem[]) => {
      const turns = extractCompletedQaTurns(items);
      if (turns.length === 0) return;
      const title = displayTutorQuestion(turns[0]!.question).slice(0, 120) || "Chapter chat";
      const nextChats = upsertSavedChat(savedChatsRef.current, {
        id: chatId,
        title,
        updatedAt: Date.now(),
        turns,
      });
      setSavedChatsRaw(JSON.stringify(nextChats));
    },
    [setSavedChatsRaw]
  );

  // Stream live Ask turns directly into the chronological timeline and persist finished Q&As.
  useEffect(() => {
    if (!ask.asked) return;
    if (ask.asking && activeQaIdRef.current === null) {
      activeQaIdRef.current = `qa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }
    const targetId = activeQaIdRef.current;
    if (!targetId) return;

    const status: "streaming" | "done" | "error" = ask.asking
      ? "streaming"
      : ask.error
        ? "error"
        : "done";

    const patch = {
      question: ask.asked,
      answer: ask.answer,
      style: ask.lastAskStyle,
      status,
      error: ask.error ?? undefined,
    };
    const nextSnapshot = upsertStreamingQa(timelineRef.current, targetId, patch);
    updateTimeline((prev) => upsertStreamingQa(prev, targetId, patch));

    if (!ask.asking && status === "done" && ask.answer.trim()) {
      const chatId = activeChatIdRef.current;
      sessionActiveChatIdStore.set(chapterId, chatId);
      persistChatSnapshot(chatId, nextSnapshot);
    }

    if (!ask.asking) {
      activeQaIdRef.current = null;
    }
  }, [ask.asked, ask.answer, ask.asking, ask.error, ask.lastAskStyle, chapterId, persistChatSnapshot, updateTimeline]);

  const toggleHistory = useCallback(() => {
    setView((curr) => (curr === "history" ? "chat" : "history"));
  }, []);

  const toggleCall = useCallback(() => {
    setView((curr) => (curr === "call" ? "chat" : "call"));
  }, []);

  const toggleSettings = useCallback(() => {
    setView((curr) => (curr === "settings" ? "chat" : "settings"));
  }, []);

  const startNewChat = useCallback(() => {
    const newId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    activeQaIdRef.current = null;
    sessionActiveChatIdStore.set(chapterId, newId);
    sessionTimelineStore.set(chapterId, []);
    setActiveChatId(newId);
    setSessionTimeline([]);
    askRef.current.setFollowUp(null);
    diagramRef.current.clear();
    setView("chat");
  }, [chapterId]);

  const selectSavedChat = useCallback(
    (chatId: string) => {
      const target = savedChatsRef.current.find((c) => c.id === chatId);
      if (!target) return;
      const restored = savedChatToTimeline(target);
      activeQaIdRef.current = null;
      sessionActiveChatIdStore.set(chapterId, chatId);
      sessionTimelineStore.set(chapterId, restored);
      setActiveChatId(chatId);
      setSessionTimeline(restored);
      askRef.current.setFollowUp(null);
      diagramRef.current.clear();
      setView("chat");
    },
    [chapterId]
  );

  const deleteSavedChat = useCallback(
    (chatId: string) => {
      const nextChats = savedChatsRef.current.filter((c) => c.id !== chatId);
      setSavedChatsRaw(JSON.stringify(nextChats));
      if (chatId === activeChatIdRef.current) {
        startNewChat();
      }
    },
    [setSavedChatsRaw, startNewChat]
  );

  const clearAllHistory = useCallback(() => {
    setSavedChatsRaw("[]");
    startNewChat();
  }, [setSavedChatsRaw, startNewChat]);

  const dismissTimelineItem = useCallback(
    (id: string) => {
      let dismissedDiagram = false;
      updateTimeline((prev) => {
        const target = prev.find((item) => item.id === id);
        if (target?.kind === "diagram") dismissedDiagram = true;
        return removeTimelineItem(prev, id);
      });
      if (dismissedDiagram) {
        diagramRef.current.clear();
      }
    },
    [updateTimeline]
  );

  const clearTimeline = useCallback(() => {
    deleteSavedChat(activeChatIdRef.current);
  }, [deleteSavedChat]);

  const sendAsk = useCallback(
    async (
      text: string,
      options?: { style?: ChapterAskStyle; depth?: ChapterAskDepth; previous?: QaTurn | null }
    ) => {
      setView("chat");
      const trimmed = text.trim();
      const currAsk = askRef.current;
      const activeStyle = options?.style ?? currAsk.style;
      const activeDepth = options?.depth ?? currAsk.depth;
      const effectivePrevious = options?.previous !== undefined ? options.previous : currAsk.followUp;
      const hasPrefetched =
        !effectivePrevious &&
        checkpointPrefetch.hasPrefetchedAsk({
          chapterId,
          question: trimmed,
          style: activeStyle,
          depth: activeDepth,
        });
      if (
        currAsk.status &&
        !currAsk.asking &&
        (!currAsk.outOfQuestions || hasPrefetched) &&
        isAskable(trimmed)
      ) {
        const qaId = `qa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        activeQaIdRef.current = qaId;
        updateTimeline((prev) =>
          upsertStreamingQa(prev, qaId, {
            question: trimmed,
            answer: "",
            style: activeStyle,
            status: "streaming",
          })
        );
      }
      await askRef.current.ask(text, options);
    },
    [chapterId, updateTimeline]
  );

  const triggerQuiz = useCallback(
    async (focus?: string, count?: number) => {
      setView("chat");
      const resolvedCount = count ?? PRACTICE_QUIZ_COUNT;
      updateTimeline((prev) =>
        upsertSingletonCard(prev, {
          id: `quiz-${Date.now()}`,
          kind: "quiz",
          focus,
          count: resolvedCount,
        })
      );
      await quizRef.current.generate(focus, count);
    },
    [updateTimeline]
  );

  const triggerDiagram = useCallback(
    async (opts?: { kind?: ChapterDiagramRequestKind; focus?: string; depth?: ChapterAskDepth }) => {
      setView("chat");
      updateTimeline((prev) =>
        upsertSingletonCard(prev, {
          id: `diagram-${Date.now()}`,
          kind: "diagram",
          focus: opts?.focus,
        })
      );
      await diagramRef.current.generate(opts);
    },
    [updateTimeline]
  );

  const triggerTeachBack = useCallback(
    (checkpoint: GuidedCheckpointInfo) => {
      setView("chat");
      updateTimeline((prev) => upsertTeachBackCard(prev, checkpoint));
    },
    [updateTimeline]
  );

  const openLiveCall = useCallback(
    (opts?: { mode?: VoiceStudyMode; topic?: string | null }) => {
      if (opts?.mode) setVoiceMode(opts.mode);
      if (opts?.topic !== undefined) setVoiceTopic(opts.topic);
      setView("call");
    },
    []
  );

  const openWindow = useCallback((element?: HTMLElement | null) => {
    opener.current =
      element ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setWindowOpen(true);
  }, []);
  const closeWindow = useCallback(() => setWindowOpen(false), []);
  const askMentor = useCallback(() => {
    opener.current = null;
    setWindowOpen(false);
    onAskMentor();
  }, [onAskMentor]);
  const takeOpener = useCallback(() => {
    const element = opener.current;
    opener.current = null;
    return element;
  }, []);

  const value = useMemo(
    () => ({
      chapterId,
      ask,
      practiceQuiz,
      diagram,
      personalization,
      sessionStats,
      recordTeachBackResult,
      chapterFlow,
      view,
      setView,
      toggleHistory,
      toggleCall,
      toggleSettings,
      savedChats,
      activeChatId: effectiveActiveChatId,
      startNewChat,
      selectSavedChat,
      deleteSavedChat,
      clearAllHistory,
      timeline,
      dismissTimelineItem,
      clearTimeline,
      sendAsk,
      triggerQuiz,
      triggerDiagram,
      triggerTeachBack,
      openLiveCall,
      voiceMode,
      setVoiceMode,
      voiceTopic,
      setVoiceTopic,
      windowOpen,
      openWindow,
      closeWindow,
      askMentor,
      takeOpener,
    }),
    [
      chapterId,
      ask,
      practiceQuiz,
      diagram,
      personalization,
      sessionStats,
      recordTeachBackResult,
      chapterFlow,
      view,
      toggleHistory,
      toggleCall,
      toggleSettings,
      savedChats,
      effectiveActiveChatId,
      startNewChat,
      selectSavedChat,
      deleteSavedChat,
      clearAllHistory,
      timeline,
      dismissTimelineItem,
      clearTimeline,
      sendAsk,
      triggerQuiz,
      triggerDiagram,
      triggerTeachBack,
      openLiveCall,
      voiceMode,
      voiceTopic,
      windowOpen,
      openWindow,
      closeWindow,
      askMentor,
      takeOpener,
    ]
  );
  return <AskChapterContext.Provider value={value}>{children}</AskChapterContext.Provider>;
}

export function useAskChapter(): AskChapterValue {
  const value = useContext(AskChapterContext);
  if (!value) throw new Error("useAskChapter needs an AskChapterProvider above it.");
  return value;
}

export function useAskChapterOptional(): AskChapterValue | null {
  return useContext(AskChapterContext);
}
