import type { QaTurn } from "@/lib/chapter-question";
import type { GuidedCheckpointInfo } from "@/lib/read-aloud/types";
import type { ChapterAskStyle } from "@/shared/api/chapters";

export type TutorView = "chat" | "history" | "call" | "settings";

export const MAX_SAVED_CHATS = 20;
export const MAX_SAVED_TURNS_PER_CHAT = 30;

export interface SavedTutorQaTurn {
  id: string;
  question: string;
  answer: string;
  style: ChapterAskStyle;
}

export interface SavedTutorChat {
  id: string;
  title: string;
  updatedAt: number;
  turns: SavedTutorQaTurn[];
}

export type TutorTimelineItem =
  | {
      id: string;
      kind: "qa";
      question: string;
      answer: string;
      style: ChapterAskStyle;
      status: "streaming" | "done" | "error";
      error?: string;
    }
  | {
      id: string;
      kind: "quiz";
      focus?: string;
      count: number;
    }
  | {
      id: string;
      kind: "diagram";
      focus?: string;
    }
  | {
      id: string;
      kind: "teach-back";
      checkpoint: GuidedCheckpointInfo;
    };

/** Converts newest-first Q&A history turns into oldest-first chronological timeline items. */
export function seedTimelineFromHistory(history: ReadonlyArray<QaTurn>): TutorTimelineItem[] {
  const items: TutorTimelineItem[] = [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i];
    if (!turn) continue;
    items.push({
      id: `qa-seed-${i}-${turn.question.slice(0, 24)}`,
      kind: "qa",
      question: turn.question,
      answer: turn.answer,
      style: "direct",
      status: "done",
    });
  }
  return items;
}

/** Updates an active Q&A turn in place or appends a new Q&A turn to the chronological timeline. */
export function upsertStreamingQa(
  items: TutorTimelineItem[],
  activeId: string,
  patch: {
    question: string;
    answer: string;
    style: ChapterAskStyle;
    status: "streaming" | "done" | "error";
    error?: string;
  }
): TutorTimelineItem[] {
  const idx = items.findIndex((item) => item.id === activeId && item.kind === "qa");
  const nextItem: TutorTimelineItem = {
    id: activeId,
    kind: "qa",
    question: patch.question,
    answer: patch.answer,
    style: patch.style,
    status: patch.status,
    ...(patch.error ? { error: patch.error } : {}),
  };
  if (idx >= 0) {
    const copy = items.slice();
    copy[idx] = nextItem;
    return copy;
  }
  return [...items, nextItem];
}

/** Moves or inserts a singleton interactive card (Quiz or Diagram) at the end of the timeline. */
export function upsertSingletonCard<
  T extends Extract<TutorTimelineItem, { kind: "quiz" | "diagram" }>,
>(items: TutorTimelineItem[], next: T): TutorTimelineItem[] {
  const filtered = items.filter((item) => item.kind !== next.kind);
  return [...filtered, next];
}

/** Places a Voice Teach-Back card at the latest timeline position, replacing any prior copy for that checkpoint. */
export function upsertTeachBackCard(
  items: TutorTimelineItem[],
  checkpoint: GuidedCheckpointInfo
): TutorTimelineItem[] {
  const targetId = `tb-${checkpoint.id}`;
  const filtered = items.filter((item) => item.id !== targetId);
  return [
    ...filtered,
    {
      id: targetId,
      kind: "teach-back",
      checkpoint,
    },
  ];
}

/** Removes a single timeline entry by ID. */
export function removeTimelineItem(items: TutorTimelineItem[], id: string): TutorTimelineItem[] {
  return items.filter((item) => item.id !== id);
}

/** Extracts completed Q&A turns from a timeline for persistent per-chapter chat history. */
export function extractCompletedQaTurns(
  items: ReadonlyArray<TutorTimelineItem>,
  maxTurns = MAX_SAVED_TURNS_PER_CHAT
): SavedTutorQaTurn[] {
  const turns: SavedTutorQaTurn[] = [];
  for (const item of items) {
    if (item.kind !== "qa" || item.status !== "done" || !item.answer.trim()) continue;
    turns.push({
      id: item.id,
      question: item.question,
      answer: item.answer,
      style: item.style,
    });
  }
  return turns.length > maxTurns ? turns.slice(turns.length - maxTurns) : turns;
}

/** Reconstructs chronological timeline items from a persisted chapter chat thread. */
export function savedChatToTimeline(chat: SavedTutorChat): TutorTimelineItem[] {
  return chat.turns.map((turn) => ({
    id: turn.id,
    kind: "qa",
    question: turn.question,
    answer: turn.answer,
    style: turn.style,
    status: "done",
  }));
}

/** Inserts or updates a chat thread at the newest position while bounding total saved threads. */
export function upsertSavedChat(
  chats: ReadonlyArray<SavedTutorChat>,
  next: SavedTutorChat,
  maxChats = MAX_SAVED_CHATS
): SavedTutorChat[] {
  const filtered = chats.filter((chat) => chat.id !== next.id);
  return [next, ...filtered].slice(0, Math.max(1, maxChats));
}

/** Safely parses persisted chapter chat threads from localStorage JSON. */
export function parseSavedChats(raw: string | null | undefined): SavedTutorChat[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const chats: SavedTutorChat[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      if (
        typeof rec.id !== "string" ||
        !rec.id ||
        typeof rec.title !== "string" ||
        typeof rec.updatedAt !== "number" ||
        !Number.isFinite(rec.updatedAt) ||
        !Array.isArray(rec.turns)
      ) {
        continue;
      }
      const turns: SavedTutorQaTurn[] = [];
      for (const rawTurn of rec.turns) {
        if (!rawTurn || typeof rawTurn !== "object") continue;
        const t = rawTurn as Record<string, unknown>;
        if (
          typeof t.id !== "string" ||
          typeof t.question !== "string" ||
          typeof t.answer !== "string" ||
          !t.answer.trim()
        ) {
          continue;
        }
        turns.push({
          id: t.id,
          question: t.question,
          answer: t.answer,
          style: t.style === "socratic" ? "socratic" : "direct",
        });
      }
      if (turns.length === 0) continue;
      chats.push({
        id: rec.id,
        title: rec.title,
        updatedAt: rec.updatedAt,
        turns,
      });
    }
    return chats;
  } catch {
    return [];
  }
}

/** Formats a relative timestamp label for saved chat history rows. */
export function formatRelativeChatTime(updatedAt: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
