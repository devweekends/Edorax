"use client";

import { useEffect, useMemo, useRef } from "react";
import { Lightbulb, Sparkles, Volume2 } from "lucide-react";
import { HighlightsLayer, type HighlightsLayerHandle, type SelectionToolbarAction } from "@buildment/learning-ui/components/learn/highlights-layer";
import type { HighlightStore } from "@buildment/learning-ui/components/learn/highlight-types";
import { saveHighlight, updateHighlight, deleteHighlight } from "@/server/actions/highlights";
import type { HighlightView } from "@/server/actions/highlights";
import { toast } from "@/components/ui/app-toast";
import { useAskChapter } from "@/components/learn/ask-chapter-context";
import { useChapterReadAloudOptional } from "@/components/learn/chapter-read-aloud-context";
import { buildQuotedQuestion } from "@/lib/read-aloud/prompts";

/**
 * Highlights and notes for the chapter in the reader. The selection toolbar, note card and chapter list live in the
 * shared learning package so the desktop app uses the same ones. This file connects them to the web server actions,
 * keeps the floating button clear of Ask AI and the reader dock, and adds Read / Explain / Simplify quick actions.
 */
export function ChapterHighlights({
  chapterId,
  initialHighlights,
  articleRef,
  focusMode = false,
  focusHighlightId = null,
}: {
  chapterId: string;
  initialHighlights: HighlightView[];
  articleRef: React.RefObject<HTMLElement | null>;
  /** Focus mode lifts the corner buttons above the reader dock. */
  focusMode?: boolean;
  /** Opened from the notebook: scroll to this highlight and show its note. */
  focusHighlightId?: string | null;
}) {
  // The Ask AI button sits in the same bottom-right corner (ask-ai-floating.tsx). When it is there,
  // this button stacks above it (3rem button + 0.75rem gap) instead of covering it.
  const { ask, sendAsk, openWindow } = useAskChapter();
  const readAloud = useChapterReadAloudOptional();
  const layerRef = useRef<HighlightsLayerHandle>(null);
  // Lets the read-aloud player's Highlight and Note buttons save the sentence being read.
  const registerHighlighter = readAloud?.registerHighlighter;
  useEffect(
    () => registerHighlighter?.((range, options) => void layerRef.current?.highlightRange(range, options)),
    [registerHighlighter],
  );
  const stacked = ask.available;
  const toggleClassName = focusMode
    ? stacked ? "bottom-[calc(5rem+3.75rem)]" : "bottom-20"
    : stacked ? "bottom-[calc(max(1rem,env(safe-area-inset-bottom))+3.75rem)] sm:bottom-[calc(1.5rem+3.75rem)]" : "bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6";
  // The list opens just above the button (about 2.25rem tall) with a small gap.
  const panelClassName = focusMode
    ? stacked ? "bottom-[calc(5rem+3.75rem+3rem)]" : "bottom-[calc(5rem+3rem)]"
    : stacked ? "bottom-[calc(max(1rem,env(safe-area-inset-bottom))+3.75rem+3rem)] sm:bottom-[calc(1.5rem+3.75rem+3rem)]" : "bottom-[calc(max(1rem,env(safe-area-inset-bottom))+3rem)] sm:bottom-[calc(1.5rem+3rem)]";

  const store = useMemo<HighlightStore>(
    () => ({
      create: (input) => saveHighlight({ chapterId, ...input }),
      update: (id, patch) => updateHighlight({ highlightId: id, ...patch }),
      remove: async (id) => {
        const res = await deleteHighlight({ highlightId: id });
        return res.ok ? { ok: true, data: null } : res;
      },
    }),
    [chapterId],
  );

  const selectionActions = useMemo<SelectionToolbarAction[]>(() => {
    const actions: SelectionToolbarAction[] = [];
    if (readAloud?.enabled) {
      actions.push({
        id: "read",
        label: "Read",
        icon: <Volume2 className="size-3.5" aria-hidden />,
        onSelect: (_quote, range) => readAloud.playRange(range),
      });
    }
    if (ask.available) {
      actions.push({
        id: "explain",
        label: "Explain",
        icon: <Sparkles className="size-3.5" aria-hidden />,
        onSelect: (quote) => {
          openWindow();
          void sendAsk(buildQuotedQuestion("Explain this clearly: ", quote));
        },
      });
      actions.push({
        id: "simplify",
        label: "Simplify",
        icon: <Lightbulb className="size-3.5" aria-hidden />,
        onSelect: (quote) => {
          openWindow();
          void sendAsk(buildQuotedQuestion("Explain in simpler words with an example: ", quote));
        },
      });
    }
    return actions;
  }, [readAloud, ask, sendAsk, openWindow]);

  return (
    <HighlightsLayer
      controlRef={layerRef}
      articleRef={articleRef}
      initialHighlights={initialHighlights}
      store={store}
      notify={toast}
      focusHighlightId={focusHighlightId}
      libraryHref="/highlights"
      toggleClassName={toggleClassName}
      panelClassName={panelClassName}
      selectionActions={selectionActions}
    />
  );
}
