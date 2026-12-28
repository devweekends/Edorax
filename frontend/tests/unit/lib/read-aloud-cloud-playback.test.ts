import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChapterSpeechController } from "@/lib/read-aloud/controller";
import { DEFAULT_READ_ALOUD_SETTINGS, type ExtractedSentence, type ReadAloudState } from "@/lib/read-aloud/types";

const TEXTS = ["One two three four five.", "Six seven eight nine ten.", "Eleven twelve thirteen."];

function sentence(text: string, index: number): ExtractedSentence {
  return { index, text, words: [], segments: [], startOffset: 0, endOffset: 0, paragraphIndex: 0, paragraphText: text } as unknown as ExtractedSentence;
}

class FakeAudio {
  static made: FakeAudio[] = [];
  duration = 10;
  currentTime = 0;
  paused = true;
  readyState = 1;
  playbackRate = 1;
  src = "";
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onloadedmetadata: (() => void) | null = null;
  constructor() {
    FakeAudio.made.push(this);
  }
  async play() {
    this.paused = false;
  }
  pause() {
    this.paused = true;
  }
}

describe("reading joined sentences with the cloud voice", () => {
  let requests: string[];
  let respond: () => unknown;
  let state: ReadAloudState;
  let spokenByBrowser: string[];

  function start(texts = TEXTS, settings = {}) {
    const ctrl = new ChapterSpeechController(
      { ...DEFAULT_READ_ALOUD_SETTINGS, engine: "cloud", autoScroll: false, ...settings },
      (next) => {
        state = next;
      }
    );
    const inner = ctrl as unknown as { activeSentences: ExtractedSentence[]; highlighter: Record<string, unknown> };
    for (const name of ["highlightSentenceAndWord", "highlightWordOnly", "clear", "resumeAutoScroll"]) {
      inner.highlighter[name] = vi.fn();
    }
    inner.activeSentences = texts.map(sentence);
    ctrl.jumpTo(0);
    return ctrl;
  }
  const tick = (ms = 100) => vi.advanceTimersByTimeAsync(ms);
  const audio = () => FakeAudio.made.at(-1)!;

  beforeEach(() => {
    vi.useFakeTimers();
    requests = [];
    spokenByBrowser = [];
    FakeAudio.made = [];
    respond = () => ({ ok: true, blob: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }) });
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      requests.push((JSON.parse(init.body as string) as { text: string }).text);
      return respond();
    });
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn(), querySelectorAll: () => [] });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      speechSynthesis: { getVoices: () => [], cancel: vi.fn(), speak: (u: { text: string }) => spokenByBrowser.push(u.text) },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      setInterval: globalThis.setInterval,
      clearInterval: globalThis.clearInterval,
    });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads several sentences from one request and moves along with the audio", async () => {
    start();
    await tick();
    expect(requests).toEqual([TEXTS.join(" ")]);
    expect(state.sentenceIndex).toBe(0);
    audio().currentTime = 5;
    await tick();
    expect(state.sentenceIndex).toBe(1);
    audio().currentTime = 9;
    await tick();
    expect(state.sentenceIndex).toBe(2);
    audio().onended?.();
    expect(state.finishedChapter).toBe(true);
    expect(requests).toHaveLength(1);
  });

  it("continues from the same audio after a pause", async () => {
    const ctrl = start();
    await tick();
    audio().currentTime = 5;
    await tick();
    ctrl.pause();
    ctrl.resume();
    await tick();
    expect(requests).toHaveLength(1);
    expect(FakeAudio.made).toHaveLength(2);
    expect(audio().currentTime).toBeGreaterThan(3);
    expect(state.sentenceIndex).toBe(1);
  });

  it("stops partway through a clip for a guided stop that was planned later, and keeps the audio", async () => {
    const ctrl = start(TEXTS, { guidedMode: true, chapterEndAction: "none" });
    await tick();
    ctrl.setAiCheckpoints(
      [{ startSentenceIndex: 0, stopAfterSentenceIndex: 0, topic: "Counting", suggestedAction: "explain" }],
      "ready"
    );
    audio().currentTime = 5;
    await tick();
    expect(state).toMatchObject({ status: "paused", sentenceIndex: 0 });
    expect(state.pausedForCheckpoint?.heading).toBe("Counting");
    ctrl.resume();
    await tick();
    expect(state).toMatchObject({ status: "playing", sentenceIndex: 1 });
    expect(requests).toHaveLength(1);
  });

  it("fetches the next passages early, but not when the reader skips on at once", async () => {
    const long = Array.from({ length: 4 }, (_, i) => `Sentence ${i} ${"word ".repeat(55)}end.`);
    const ctrl = start(long);
    await tick(100);
    ctrl.next();
    await tick(100);
    expect(requests).toEqual([long[0], long[1]]);
    await tick(400);
    expect(requests).toEqual(long);
  });

  it("asks a slow voice model once, then reads on with the browser voice", async () => {
    respond = () => ({ ok: false, status: 504, json: async () => ({ message: "Timed out.", code: "TTS_TIMEOUT" }) });
    const ctrl = start();
    await tick();
    expect(spokenByBrowser).toEqual([TEXTS[0]]);
    expect(state.error).toMatch(/too slow/);
    ctrl.next();
    await tick();
    expect(spokenByBrowser).toEqual([TEXTS[0], TEXTS[1]]);
    expect(requests).toHaveLength(1);

    ctrl.updateSettings({ ...DEFAULT_READ_ALOUD_SETTINGS, engine: "cloud", cloudTtsModel: "gemini-3.8-flash-lite-tts" });
    ctrl.next();
    await tick();
    expect(requests).toHaveLength(2);
  });

  /** Adds a diagram after the given sentence. */
  function addDiagram(ctrl: ChapterSpeechController, index: number) {
    const inner = ctrl as unknown as { activeSentences: ExtractedSentence[]; pageSentences: ExtractedSentence[] };
    inner.activeSentences[index]!.nativeActivity = {
      id: "diagram-1",
      kind: "diagram",
      label: "Build cache",
      promptText: "",
      containerEl: {},
    } as unknown as NonNullable<ExtractedSentence["nativeActivity"]>;
    inner.pageSentences = inner.activeSentences;
    vi.spyOn(ctrl, "scan").mockReturnValue(inner.activeSentences);
  }

  it("says the chapter is finished when it ends with an exercise", async () => {
    const ctrl = start(["Only one sentence here."]);
    addDiagram(ctrl, 0);
    await tick();
    audio().onended?.();
    expect(state.pausedForActivity?.label).toBe("Build cache");
    ctrl.resume();
    expect(state).toMatchObject({ status: "idle", finishedChapter: true, pausedForActivity: null });
  });

  it("still offers the guided check-in when the chapter ends with an exercise", async () => {
    const ctrl = start(["Only one sentence here."], { guidedMode: true });
    addDiagram(ctrl, 0);
    await tick();
    audio().onended?.();
    ctrl.resume();
    expect(state).toMatchObject({ status: "paused", pausedForActivity: null });
    expect(state.pausedForCheckpoint?.kind).toBe("chapter-end");
    ctrl.dismissCheckpoint();
    expect(state).toMatchObject({ status: "idle", pausedForCheckpoint: null });
  });

  it("reads a finished chapter again from the start, with the same pauses", async () => {
    const ctrl = start(TEXTS.slice(0, 2));
    addDiagram(ctrl, 0);
    await tick();
    audio().onended?.();
    expect(state.pausedForActivity?.id).toBe("diagram-1");
    ctrl.resume();
    await tick();
    audio().onended?.();
    expect(state).toMatchObject({ finishedChapter: true, sentenceIndex: 1 });

    ctrl.play();
    await tick();
    expect(state).toMatchObject({ status: "playing", sentenceIndex: 0 });
    audio().onended?.();
    expect(state.pausedForActivity?.id).toBe("diagram-1");
  });

  it("shows that the voice is loading only while there is a real wait", async () => {
    let answer = () => {};
    const ready = { ok: true, blob: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }) };
    respond = () => new Promise((resolve) => (answer = () => resolve(ready)));
    const ctrl = start();
    await tick(100);
    expect(state.voiceLoading).toBe(false);
    await tick(300);
    expect(state.voiceLoading).toBe(true);
    answer();
    await tick();
    expect(state.voiceLoading).toBe(false);

    ctrl.updateSettings({ ...DEFAULT_READ_ALOUD_SETTINGS, engine: "cloud", cloudVoiceName: "Puck" });
    ctrl.jumpTo(1);
    await tick(400);
    expect(state.voiceLoading).toBe(true);
    ctrl.pause();
    expect(state).toMatchObject({ status: "paused", voiceLoading: false });
    await tick(400);
    expect(state.voiceLoading).toBe(false);
  });
});
