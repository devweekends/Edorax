import type { WordSpan } from "./types";

export interface TextSegmentSpan {
  text: string;
  start: number;
  end: number;
}

export interface SpeechChunk {
  text: string;
  startOffset: number;
  endOffset: number;
}

type SegmenterConstructor = new (
  locale?: string,
  options?: { granularity: "sentence" | "word" | "grapheme" }
) => {
  segment(input: string): Iterable<{ segment: string; index: number; isWordLike?: boolean }>;
};

function getSegmenter(): SegmenterConstructor | undefined {
  const intlAny = Intl as unknown as { Segmenter?: SegmenterConstructor };
  return intlAny.Segmenter;
}

/** Splits paragraph text into sentences while merging tiny punctuation fragments and abbreviations. */
export function segmentSentences(text: string): TextSegmentSpan[] {
  if (!text || !text.trim()) return [];

  const Segmenter = getSegmenter();
  const raw: TextSegmentSpan[] = [];

  if (Segmenter) {
    const segmenter = new Segmenter("en", { granularity: "sentence" });
    for (const part of segmenter.segment(text)) {
      const trimmed = part.segment.trim();
      if (!trimmed) continue;
      const leadingWs = part.segment.length - part.segment.trimStart().length;
      const start = part.index + leadingWs;
      const end = start + trimmed.length;
      raw.push({ text: trimmed, start, end });
    }
  } else {
    const regex = /[^.!?\n]+(?:[.!?]+["')\]]*|$)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const trimmed = match[0].trim();
      if (!trimmed) continue;
      const leadingWs = match[0].length - match[0].trimStart().length;
      const start = match.index + leadingWs;
      const end = start + trimmed.length;
      raw.push({ text: trimmed, start, end });
    }
  }

  const abbrevEndRegex = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Fig|No)\.$/i;
  const merged: TextSegmentSpan[] = [];
  for (const seg of raw) {
    const hasWordChar = /[\p{L}\p{N}]/u.test(seg.text);
    const prev = merged[merged.length - 1];
    if (prev && (!hasWordChar || abbrevEndRegex.test(prev.text))) {
      prev.end = seg.end;
      prev.text = text.slice(prev.start, prev.end).trim();
    } else if (hasWordChar) {
      merged.push({ ...seg });
    }
  }

  return merged;
}

/** Splits a sentence into word spans with character offsets. */
export function segmentWords(sentenceText: string): WordSpan[] {
  if (!sentenceText) return [];

  const Segmenter = getSegmenter();
  const words: WordSpan[] = [];

  if (Segmenter) {
    const segmenter = new Segmenter("en", { granularity: "word" });
    for (const part of segmenter.segment(sentenceText)) {
      const isWord = part.isWordLike ?? /[\p{L}\p{N}]/u.test(part.segment);
      if (!isWord) continue;
      words.push({
        index: words.length,
        text: part.segment,
        start: part.index,
        end: part.index + part.segment.length,
      });
    }
  } else {
    const regex = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(sentenceText)) !== null) {
      words.push({
        index: words.length,
        text: match[0],
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  return words;
}

/** Finds the word index corresponding to a SpeechSynthesis boundary character offset. */
export function findWordIndexAtCharOffset(words: WordSpan[], charOffset: number): number {
  if (words.length === 0) return -1;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (charOffset >= w.start && charOffset < w.end) return i;
    if (charOffset < w.start) return i;
  }
  return words.length - 1;
}

/**
 * Splits long sentences into clause chunks <= maxLen chars while keeping exact character offsets
 * so browser SpeechSynthesis stays responsive instead of stalling around 15 seconds.
 */
export function chunkLongSentence(sentenceText: string, maxLen = 220): SpeechChunk[] {
  if (!sentenceText) return [];
  if (sentenceText.length <= maxLen) {
    return [{ text: sentenceText, startOffset: 0, endOffset: sentenceText.length }];
  }

  const chunks: SpeechChunk[] = [];
  let cursor = 0;
  const len = sentenceText.length;

  while (cursor < len) {
    while (cursor < len && /\s/.test(sentenceText[cursor])) cursor++;
    if (cursor >= len) break;

    if (len - cursor <= maxLen) {
      const slice = sentenceText.slice(cursor).trimEnd();
      if (slice) {
        chunks.push({
          text: slice,
          startOffset: cursor,
          endOffset: cursor + slice.length,
        });
      }
      break;
    }

    const windowEnd = cursor + maxLen;
    let splitAt = -1;

    for (let i = windowEnd; i > cursor + Math.floor(maxLen * 0.4); i--) {
      const ch = sentenceText[i - 1];
      if ((ch === ";" || ch === ":" || ch === "," || ch === "\u2014") && /\s/.test(sentenceText[i] ?? "")) {
        splitAt = i;
        break;
      }
    }

    if (splitAt === -1) {
      for (let i = windowEnd; i > cursor + 20; i--) {
        if (/\s/.test(sentenceText[i])) {
          splitAt = i;
          break;
        }
      }
    }

    if (splitAt === -1) {
      splitAt = windowEnd;
    }

    const trimmed = sentenceText.slice(cursor, splitAt).trimEnd();
    if (trimmed) {
      chunks.push({
        text: trimmed,
        startOffset: cursor,
        endOffset: cursor + trimmed.length,
      });
    }
    cursor = splitAt;
  }

  return chunks;
}
