import { describe, expect, it } from "vitest";
import {
  buildPassage,
  estimateSentenceTimings,
  measureSentenceTimings,
  planPassage,
} from "@/lib/read-aloud/speech-passages";

const texts = (...items: string[]) => items.map((text) => ({ text }));
const never = () => false;

/** A mono 16-bit WAV made of [seconds, loud?] parts. */
function wav(parts: [number, boolean][]): ArrayBuffer {
  const rate = 8000;
  const samples = parts.flatMap(([seconds, loud]) =>
    Array.from({ length: Math.round(seconds * rate) }, (_, i) => (loud ? (i % 8 < 4 ? 9000 : -9000) : 0))
  );
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, sample, true));
  return view.buffer as ArrayBuffer;
}

describe("speech passages", () => {
  it("joins short sentences up to the length limit and ends headings with a full stop", () => {
    const sentences = texts("Build cache", "Docker checks each step.", "It reuses layers.");
    expect(planPassage(sentences, 0, 200, never)).toEqual({
      start: 0,
      end: 2,
      text: "Build cache. Docker checks each step. It reuses layers.",
      weights: [12, 24, 17],
    });
    expect(planPassage(sentences, 0, 40, never)).toMatchObject({ start: 0, end: 1 });
  });

  it("never joins across a point where reading may pause", () => {
    expect(planPassage(texts("One.", "Two.", "Three."), 0, 200, (i) => i === 1)).toMatchObject({ end: 1 });
  });

  it("keeps a sentence over the limit on its own and unchanged", () => {
    const long = "word ".repeat(100).trim();
    expect(planPassage(texts(long, "Next."), 0, 320, never)).toMatchObject({ end: 0, text: long });
    expect(planPassage(texts("Only."), 1, 320, never)).toBeNull();
  });

  it("speaks code as words when the sentence has spoken text", () => {
    expect(buildPassage([{ text: "a++", spokenText: "a plus plus" }, { text: "Done." }], 0, 1).text).toBe(
      "a plus plus. Done."
    );
  });
});

describe("sentence timings", () => {
  it("uses the long pauses between sentences, not the short ones at commas", () => {
    // Two sentences of equal length; the second is read slowly, so length alone would be wrong.
    const audio = wav([[0.5, true], [0.12, false], [0.5, true], [0.5, false], [2, true]]);
    const [first, second] = measureSentenceTimings([20, 20], audio);
    const total = 3.62;
    expect(first!.end * total).toBeCloseTo(1.12, 1);
    expect(second!.start * total).toBeCloseTo(1.47, 1);
    expect(second!.end).toBe(1);
  });

  it("keeps breaks in order for several sentences", () => {
    const audio = wav([[1, true], [0.4, false], [0.3, true], [0.4, false], [1, true], [0.4, false], [1, true]]);
    const starts = measureSentenceTimings([10, 3, 10, 10], audio).map((t) => t.start * 4.5);
    [0, 1.25, 1.95, 3.35].forEach((at, i) => expect(starts[i]).toBeCloseTo(at, 1));
  });

  it("falls back to sentence lengths when the audio cannot be read or has too few pauses", () => {
    const estimate = estimateSentenceTimings([10, 30]);
    expect(estimate).toEqual([{ start: 0, end: 0.25 }, { start: 0.25, end: 1 }]);
    expect(measureSentenceTimings([10, 30], new Uint8Array([1, 2, 3]).buffer)).toEqual(estimate);
    expect(measureSentenceTimings([10, 30], wav([[2, true]]))).toEqual(estimate);
    expect(measureSentenceTimings([10, 30], wav([[2, false]]))).toEqual(estimate);
  });
});
