"use client";

import { useCallback, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { ownKeyFailure, type ChapterQuestionStatus } from "@/lib/chapter-question";
import type {
  ChapterAskDepth,
  ChapterDiagramData,
  ChapterDiagramRequestKind,
  ChapterDiagramResponse,
} from "@/shared/api/chapters";

type DiagramSession = {
  diagram: ChapterDiagramData | null;
  lastFocus: string | undefined;
};

const sessionDiagramStore = new Map<string, DiagramSession>();

function friendlyDiagramError(error: unknown): string {
  const { status, code, message } = (error ?? {}) as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof status !== "number") return "We could not create a diagram just now. Please try again in a moment.";
  const keyFailure = ownKeyFailure(error);
  if (keyFailure) return keyFailure;
  if (code === "QA_PAUSED") return "Questions are paused for today. Please try again tomorrow.";
  if (code === "QA_UNAVAILABLE") return "Diagrams are not available right now.";
  if (code === "DIAGRAM_REFUSED" && typeof message === "string") return message;
  if (status === 429 && typeof message === "string") return message;
  if (status === 401) return "Sign in again to generate a diagram.";
  return "We could not create a diagram just now. Please try again in a moment.";
}

/** Manages on-demand concept diagrams for the active chapter. */
export function useChapterDiagram(input: {
  chapterId: string;
  status: ChapterQuestionStatus | null;
  depth?: ChapterAskDepth;
  onQuotaUpdate: (next: { remaining: number; dailyLimit: number }) => void;
}) {
  const { chapterId, status, depth, onQuotaUpdate } = input;
  const [session, setSession] = useState<DiagramSession>(
    () => sessionDiagramStore.get(chapterId) ?? { diagram: null, lastFocus: undefined }
  );
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = useCallback(
    async (opts?: { kind?: ChapterDiagramRequestKind; focus?: string; depth?: ChapterAskDepth }) => {
      if (!status || generating || status.remaining <= 0) return;
      const focus = opts?.focus !== undefined ? opts.focus.trim() || undefined : session.lastFocus;
      setGenerating(true);
      setError(null);
      try {
        const res = await apiFetch<ChapterDiagramResponse>(`/api/v1/chapters/${chapterId}/diagram`, {
          method: "POST",
          json: {
            kind: opts?.kind ?? "auto",
            ...(focus ? { focus: focus.slice(0, 400) } : {}),
            ...(opts?.depth ?? depth ? { depth: opts?.depth ?? depth } : {}),
          },
        });
        onQuotaUpdate({ remaining: res.remaining, dailyLimit: res.dailyLimit });
        const nextSession: DiagramSession = { diagram: res.diagram, lastFocus: focus };
        sessionDiagramStore.set(chapterId, nextSession);
        setSession(nextSession);
      } catch (caught) {
        setError(friendlyDiagramError(caught));
      } finally {
        setGenerating(false);
      }
    },
    [chapterId, depth, generating, onQuotaUpdate, session.lastFocus, status]
  );

  const clear = useCallback(() => {
    setError(null);
    const nextSession: DiagramSession = { diagram: null, lastFocus: undefined };
    sessionDiagramStore.set(chapterId, nextSession);
    setSession(nextSession);
  }, [chapterId]);

  return {
    diagram: session.diagram,
    lastFocus: session.lastFocus,
    generating,
    error,
    generate,
    clear,
  };
}

export type ChapterDiagramState = ReturnType<typeof useChapterDiagram>;
