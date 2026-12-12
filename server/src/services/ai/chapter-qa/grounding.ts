function extractMeaningfulTokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
}

/**
 * Rejects client-submitted passages that bear almost no lexical overlap with the chapter's
 * canonical teaching text. Skips short stub chapters (< 40 tokens) and short passages (< 12 tokens).
 */
export function isGroundedInChapterText(candidate: string, chapterTeachingText: string): boolean {
  const chapterTokens = new Set(extractMeaningfulTokens(chapterTeachingText));
  if (chapterTokens.size < 40) return true;
  const candidateTokens = extractMeaningfulTokens(candidate);
  if (candidateTokens.length < 12) return true;
  let matched = 0;
  for (const tok of candidateTokens) {
    if (chapterTokens.has(tok)) matched += 1;
  }
  return matched / candidateTokens.length >= 0.25;
}
