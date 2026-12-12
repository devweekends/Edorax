"use client";

import { saveHighlight } from "@/server/actions/highlights";

/**
 * Persists a Tutor explanation or diagram note into the chapter's highlights/notebook
 * store, gracefully retrying with a unique prefix if the anchor quote already has a highlight.
 */
export async function saveTutorNoteToChapter(input: {
  chapterId: string;
  quote: string;
  note: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanNote = input.note.trim().slice(0, 4900);
  if (!cleanNote) {
    return { ok: false, error: "Nothing to save yet." };
  }
  const cleanQuote = input.quote.replace(/\s+/g, " ").trim().slice(0, 480) || cleanNote.slice(0, 480);

  const first = await saveHighlight({
    chapterId: input.chapterId,
    color: "BLUE",
    quote: cleanQuote,
    occurrence: 0,
    note: cleanNote,
  });
  if (first.ok) return { ok: true };

  if (first.error.toLowerCase().includes("already highlighted")) {
    const taggedQuote = `Tutor note · ${cleanQuote}`.slice(0, 480);
    const second = await saveHighlight({
      chapterId: input.chapterId,
      color: "BLUE",
      quote: taggedQuote,
      occurrence: 0,
      note: cleanNote,
    });
    if (second.ok) return { ok: true };
    return { ok: false, error: second.error };
  }

  return { ok: false, error: first.error };
}
