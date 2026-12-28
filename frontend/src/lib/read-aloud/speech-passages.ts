/**
 * Cloud voice reads several sentences per request: one request per sentence leaves a silent gap whenever
 * a sentence plays faster than the next one is made, and uses up the learner's voice allowance quickly.
 */

/** Longest passage sent in one request (about 20 seconds of speech). Must stay under the endpoint's limit. */
export const MAX_PASSAGE_CHARS = 320;
/** Shorter first passage, so the voice starts sooner when nothing has been fetched yet. */
export const FIRST_PASSAGE_CHARS = 100;

/** Sentences `start` to `end` (inclusive), spoken from one audio clip. */
export interface SpeechPassage {
  start: number;
  end: number;
  text: string;
  /** Spoken length of each sentence, in characters. */
  weights: number[];
}

type Speakable = { text: string; spokenText?: string };

/** Ends headings and labels with a full stop, so the voice pauses after them. */
function spokenSentence(sentence: Speakable): string {
  const text = (sentence.spokenText ?? sentence.text).trim();
  return /[.!?:;\u2026]["'\u2019\u201d)\]]*$/.test(text) ? text : `${text}.`;
}

export function buildPassage(sentences: readonly Speakable[], start: number, end: number): SpeechPassage {
  if (start === end) {
    const only = sentences[start]!;
    const text = only.spokenText ?? only.text;
    return { start, end, text, weights: [text.length] };
  }
  const parts = sentences.slice(start, end + 1).map(spokenSentence);
  return { start, end, text: parts.join(" "), weights: parts.map((part) => part.length) };
}

/** Joins sentences from `start` until the length limit or a point where reading may pause. */
export function planPassage(
  sentences: readonly Speakable[],
  start: number,
  maxChars: number,
  breaksAfter: (index: number) => boolean
): SpeechPassage | null {
  const first = sentences[start];
  if (!first) return null;
  let end = start;
  let length = spokenSentence(first).length;
  while (end + 1 < sentences.length && !breaksAfter(end)) {
    length += 1 + spokenSentence(sentences[end + 1]!).length;
    if (length > maxChars) break;
    end += 1;
  }
  return buildPassage(sentences, start, end);
}

/** When one sentence is spoken, as fractions (0 to 1) of the clip. */
export interface SentenceTiming {
  start: number;
  end: number;
}

const FRAME_SECONDS = 0.01;
const MIN_PAUSE_SECONDS = 0.08;
/** How much a longer pause outweighs being away from where the sentence length says it should be. */
const PAUSE_WEIGHT = 4;
/** Start a sentence slightly before its first sound, so a soft first word is not cut on a jump. */
const LEAD_IN_SECONDS = 0.15;

/** Timings from sentence lengths alone, for audio whose pauses cannot be read. */
export function estimateSentenceTimings(weights: readonly number[]): SentenceTiming[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  let cursor = 0;
  return weights.map((weight) => {
    const start = cursor / total;
    cursor += weight;
    return { start, end: cursor / total };
  });
}

/** Finds where each sentence is spoken by matching the pauses in the audio to the sentence lengths. */
export function measureSentenceTimings(weights: readonly number[], audio: ArrayBuffer): SentenceTiming[] {
  const estimate = estimateSentenceTimings(weights);
  if (weights.length < 2) return estimate;
  const pcm = readWavPcm(audio);
  if (!pcm) return estimate;

  const frameSize = Math.max(1, Math.round(pcm.sampleRate * FRAME_SECONDS)) * pcm.channels;
  const frameCount = Math.floor(pcm.length / frameSize);
  const levels: number[] = [];
  let peak = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    let sum = 0;
    for (let i = 0; i < frameSize; i += 1) sum += pcm.sampleAt(frame * frameSize + i) ** 2;
    const level = Math.sqrt(sum / frameSize);
    levels.push(level);
    if (level > peak) peak = level;
  }
  if (peak === 0) return estimate;

  // Pauses, each with the amount of speech heard before it. Leading and trailing silence are not pauses.
  const quiet = peak * 0.03;
  const pauses: { from: number; to: number; spokenBefore: number }[] = [];
  let spoken = 0;
  let quietFrom = -1;
  levels.forEach((level, frame) => {
    if (level < quiet) {
      if (quietFrom < 0) quietFrom = frame;
      return;
    }
    if (quietFrom >= 0 && spoken > 0 && (frame - quietFrom) * FRAME_SECONDS >= MIN_PAUSE_SECONDS) {
      pauses.push({ from: quietFrom, to: frame, spokenBefore: spoken * FRAME_SECONDS });
    }
    quietFrom = -1;
    spoken += 1;
  });
  const breaks = weights.length - 1;
  if (pauses.length < breaks) return estimate;

  // Pick one pause per sentence break, in order, with the lowest total cost.
  const spokenSeconds = spoken * FRAME_SECONDS;
  let previous = pauses.map(() => 0);
  const choices: number[][] = [];
  for (let k = 0; k < breaks; k += 1) {
    const expected = estimate[k]!.end * spokenSeconds;
    const costs: number[] = [];
    const from: number[] = [];
    let bestBefore = k === 0 ? 0 : Number.POSITIVE_INFINITY;
    let bestBeforeAt = -1;
    pauses.forEach((pause, j) => {
      if (k > 0 && j > 0 && previous[j - 1]! < bestBefore) {
        bestBefore = previous[j - 1]!;
        bestBeforeAt = j - 1;
      }
      const seconds = Math.min(0.8, (pause.to - pause.from) * FRAME_SECONDS);
      costs.push(bestBefore + Math.abs(pause.spokenBefore - expected) - PAUSE_WEIGHT * seconds);
      from.push(bestBeforeAt);
    });
    previous = costs;
    choices.push(from);
  }
  let at = previous.indexOf(Math.min(...previous));
  const picked: number[] = [];
  for (let k = breaks - 1; k >= 0; k -= 1) {
    picked.unshift(at);
    at = choices[k]![at]!;
  }

  const leadIn = LEAD_IN_SECONDS / FRAME_SECONDS;
  return weights.map((_, i) => {
    const before = i > 0 ? pauses[picked[i - 1]!]! : null;
    const after = i < breaks ? pauses[picked[i]!]! : null;
    return {
      start: before ? Math.max(before.from, before.to - leadIn) / levels.length : 0,
      end: after ? after.from / levels.length : 1,
    };
  });
}

/** The samples of a 16-bit PCM WAV file, or null for any other audio. */
function readWavPcm(
  audio: ArrayBuffer
): { sampleRate: number; channels: number; length: number; sampleAt: (index: number) => number } | null {
  const view = new DataView(audio);
  const tag = (offset: number) =>
    offset + 4 <= view.byteLength
      ? String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(offset + i)))
      : "";
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let format: { sampleRate: number; channels: number } | null = null;
  for (let offset = 12; offset + 8 <= view.byteLength; ) {
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (tag(offset) === "fmt " && body + 16 <= view.byteLength) {
      if (view.getUint16(body, true) !== 1 || view.getUint16(body + 14, true) !== 16) return null;
      format = { channels: Math.max(1, view.getUint16(body + 2, true)), sampleRate: view.getUint32(body + 4, true) };
    } else if (tag(offset) === "data") {
      if (!format?.sampleRate) return null;
      const length = Math.floor(Math.min(size, view.byteLength - body) / 2);
      return { ...format, length, sampleAt: (index) => view.getInt16(body + index * 2, true) };
    }
    offset = body + size + (size % 2);
  }
  return null;
}
