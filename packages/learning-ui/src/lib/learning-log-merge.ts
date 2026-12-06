/**
 * Applies answers that arrive from the server to what the learner has on screen.
 * An answer the learner has typed in this visit always wins, because the server copy
 * can be older than the last few keystrokes (the save waits for a short pause).
 */
export function mergeIncomingAnswers(
  current: Record<string, string>,
  incoming: Record<string, string>,
  edited: ReadonlySet<string>,
): Record<string, string> {
  const next = { ...current };
  for (const [id, text] of Object.entries(incoming)) {
    if (!edited.has(id)) next[id] = text;
  }
  return next;
}
