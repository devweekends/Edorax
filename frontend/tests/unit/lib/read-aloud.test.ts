import { describe, expect, it, vi } from "vitest";
import {
  chunkLongSentence,
  findWordIndexAtCharOffset,
  segmentSentences,
  segmentWords,
} from "@/lib/read-aloud/segmentation";
import { createDomRange } from "@/lib/read-aloud/extractor";
import {
  detectNativeActivityContainer,
  extractActivityFeedbackText,
  isCardOrActivityContainer,
  isPromptElementInsideActivity,
} from "@/lib/read-aloud/page-activity";
import {
  formatVoiceSnoozeRemaining,
  getNextUnplannedWindowStart,
  inferSectionSuggestedAction,
  isVoiceSnoozed,
  mergeCheckpointPlans,
  resolveChapterEndAction,
  resolveGuidedAction,
  selectCheckpointWindow,
} from "@/lib/read-aloud/checkpoints";
import { CloudTtsCache, CloudTtsError } from "@/lib/read-aloud/cloud-tts-cache";
import { PrefetchStore } from "@/lib/read-aloud/checkpoint-prefetch-cache";
import {
  buildActivityHintPrompt,
  buildChapterEndSummaryPrompt,
  buildCheckpointExplainPrompt,
  buildCheckpointSummaryPrompt,
  buildQuotedQuestion,
  buildTeachBackExcerpt,
} from "@/lib/read-aloud/prompts";
import {
  buildActivityPauseSpeech,
  buildCheckpointPauseSpeech,
  buildPracticeQuizFeedbackSpeech,
  buildPracticeQuizQuestionSpeech,
  buildPracticeQuizSummarySpeech,
  buildTeachBackFeedbackSpeech,
} from "@/lib/read-aloud/teacher-voice-script";
import { filterEnglishVoices, isChildOrNoveltyVoice, pickPreferredBrowserVoice } from "@/lib/read-aloud/voice-selection";
import { ChapterSpeechController } from "@/lib/read-aloud/controller";
import { CLOUD_VOICE_OPTIONS, DEFAULT_READ_ALOUD_SETTINGS, type ReadAloudState } from "@/lib/read-aloud/types";

function makeElementStub(opts: {
  tagName: string;
  id?: string;
  attrs?: Record<string, string>;
  textContent?: string;
  matchesSelector?: (selector: string) => boolean;
  querySelector?: (selector: string) => unknown;
  querySelectorAll?: (selector: string) => unknown[];
}): Element {
  const attrs = opts.attrs ?? {};
  return {
    tagName: opts.tagName,
    id: opts.id ?? "",
    textContent: opts.textContent ?? "",
    getAttribute: (name: string) => attrs[name] ?? null,
    hasAttribute: (name: string) => Object.prototype.hasOwnProperty.call(attrs, name),
    querySelector: opts.querySelector ?? (() => null),
    querySelectorAll: opts.querySelectorAll ?? (() => []),
    closest: (selector: string) => (opts.matchesSelector?.(selector) ? {} : null),
  } as unknown as Element;
}

describe("read-aloud segmentation", () => {
  it("splits paragraphs into sentences and merges common abbreviations", () => {
    const text = "Dr. Smith checked e.g. the queue. Every message arrived! Did it retry?";
    const segments = segmentSentences(text);
    expect(segments.map((s) => s.text)).toEqual([
      "Dr. Smith checked e.g. the queue.",
      "Every message arrived!",
      "Did it retry?",
    ]);
  });

  it("maps character offsets back to word indices", () => {
    const words = segmentWords("Load balancers distribute HTTP traffic.");
    expect(words.map((w) => w.text)).toEqual(["Load", "balancers", "distribute", "HTTP", "traffic"]);
    expect(findWordIndexAtCharOffset(words, 0)).toBe(0);
    expect(findWordIndexAtCharOffset(words, 7)).toBe(1);
    expect(findWordIndexAtCharOffset(words, 999)).toBe(words.length - 1);
  });

  it("chunks long sentences on clause boundaries while preserving offsets", () => {
    const long =
      "First, inspect the server logs carefully; second, check the upstream health endpoint; third, verify the cache invalidation queue; finally, confirm the database pool has spare connections available under peak load today.";
    const chunks = chunkLongSentence(long, 90);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(90);
      expect(long.slice(chunk.startOffset, chunk.endOffset)).toBe(chunk.text);
    }
  });
});

describe("read-aloud voice selection", () => {
  const voices = [
    { name: "Microsoft Ana Online", voiceURI: "ana", lang: "en-US", default: false, localService: true },
    { name: "Microsoft David", voiceURI: "david", lang: "en-US", default: false, localService: true },
    { name: "Google US English", voiceURI: "google-en", lang: "en-US", default: true, localService: false },
  ] as unknown as SpeechSynthesisVoice[];

  it("filters novelty/child voices when selecting a default teacher voice", () => {
    expect(isChildOrNoveltyVoice(voices[0])).toBe(true);
    expect(isChildOrNoveltyVoice(voices[1])).toBe(false);
    expect(pickPreferredBrowserVoice(voices)?.voiceURI).toBe("google-en");
  });

  it("honors explicit voice preferences", () => {
    expect(pickPreferredBrowserVoice(voices, "david")?.voiceURI).toBe("david");
  });
});

describe("read-aloud Edorax activity awareness", () => {
  it("detects native LearnPanelShell cards via data-learn-panel", () => {
    const predictEl = makeElementStub({
      tagName: "SECTION",
      attrs: { "data-learn-panel": "predict" },
    });
    expect(detectNativeActivityContainer(predictEl)).toEqual({
      kind: "predict",
      label: "Predict",
    });

    const mainEl = makeElementStub({
      tagName: "MAIN",
      attrs: { "data-learn-panel": "predict" },
    });
    expect(detectNativeActivityContainer(mainEl)).toBeNull();
  });

  it("detects checkpoint cards via data-checkpoint and id hint", () => {
    const quizCard = makeElementStub({
      tagName: "DIV",
      id: "quiz-step-1",
      attrs: { "data-checkpoint": "" },
      querySelector: () => ({}),
    });
    expect(detectNativeActivityContainer(quizCard)).toEqual({
      kind: "quiz",
      label: "Quiz",
    });

    const doneCodeCard = makeElementStub({
      tagName: "DIV",
      id: "checkpoint-demo-code",
      attrs: { "data-checkpoint": "done", "data-code-exercise": "true" },
      querySelector: () => ({}),
    });
    expect(detectNativeActivityContainer(doneCodeCard)).toEqual({
      kind: "activity",
      label: "Code exercise",
      completed: true,
    });

    const checklistEl = makeElementStub({
      tagName: "DIV",
      attrs: { "data-checklist": "true" },
    });
    expect(detectNativeActivityContainer(checklistEl)).toEqual({
      kind: "activity",
      label: "Checklist",
    });

    const logEl = makeElementStub({
      tagName: "DIV",
      attrs: { "data-learning-log": "true" },
    });
    expect(detectNativeActivityContainer(logEl)).toEqual({
      kind: "open-question",
      label: "Reflection",
    });

    const canvasFig = makeElementStub({
      tagName: "FIGURE",
      attrs: { "aria-label": "Retry chart" },
      querySelector: () => ({}),
    });
    expect(detectNativeActivityContainer(canvasFig)).toEqual({
      kind: "activity",
      label: "Interactive exercise",
    });
  });

  it("extracts clean deduplicated feedback text while stripping badge noise", () => {
    const card = makeElementStub({
      tagName: "SECTION",
      querySelectorAll: () => [
        { textContent: "Correct\nA cache absorbs repeated reads before they hit Postgres.\n+10%" },
        { textContent: "Your pick" },
      ],
    });
    expect(extractActivityFeedbackText(card)).toBe(
      "A cache absorbs repeated reads before they hit Postgres."
    );
  });
});

describe("read-aloud prompt and chrome filtering", () => {
  it("filters Quiz badge chrome while keeping the actual quiz question prompt, and identifies card containers", () => {
    const badgeEl = makeElementStub({
      tagName: "P",
      textContent: "Knowledge check",
    });
    const questionEl = makeElementStub({
      tagName: "P",
      textContent: "Why must keys commit atomically with the payment mutation?",
    });
    const srOnlyEl = makeElementStub({
      tagName: "SPAN",
      textContent: "Duplicate screen-reader summary.",
      matchesSelector: (sel) => sel.includes(".sr-only"),
    });
    const quizContainer = makeElementStub({
      tagName: "DIV",
      id: "checkpoint-quiz-1",
      attrs: { "data-checkpoint": "open" },
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === "p" ? [badgeEl, questionEl] : []),
    });
    const mustReadContainer = makeElementStub({
      tagName: "SECTION",
      attrs: { "data-must-read": "true" },
    });

    expect(isPromptElementInsideActivity(badgeEl, quizContainer, "Quiz")).toBe(false);
    expect(isPromptElementInsideActivity(questionEl, quizContainer, "Quiz")).toBe(true);
    expect(isPromptElementInsideActivity(srOnlyEl, quizContainer, "Quiz")).toBe(false);
    expect(isCardOrActivityContainer(mustReadContainer)).toBe(true);
  });

  it("keeps Hands-On Submission Check prompts starting with Submit while skipping Your turn and submitted answers", () => {
    const yourTurnEl = makeElementStub({ tagName: "P", textContent: "Your turn" });
    const submitPromptEl = makeElementStub({
      tagName: "P",
      textContent:
        "Submit the GitHub commit URL for your distributed systems lab (Parts 1-3 with README, results.md, and automated tests) and briefly summarize what you implemented.",
    });
    const submittedAnswerEl = makeElementStub({
      tagName: "P",
      textContent: "The submitted GitHub commit includes a complete implementation of Parts 1 through 3.",
    });
    const openQuestionContainer = makeElementStub({
      tagName: "DIV",
      id: "checkpoint-local-github-commit-check",
      attrs: { "data-checkpoint": "done" },
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === "p" ? [yourTurnEl, submitPromptEl, submittedAnswerEl] : []),
    });

    expect(isPromptElementInsideActivity(yourTurnEl, openQuestionContainer, "Open question")).toBe(false);
    expect(isPromptElementInsideActivity(submitPromptEl, openQuestionContainer, "Open question")).toBe(true);
    expect(isPromptElementInsideActivity(submittedAnswerEl, openQuestionContainer, "Open question")).toBe(false);
  });
});

describe("read-aloud DOM range construction", () => {
  it("builds a Range spanning multiple text segments accurately", () => {
    const textA = { nodeValue: "Hello " } as unknown as Text;
    const textB = { nodeValue: "world!" } as unknown as Text;
    let recordedStart: [Node, number] | null = null;
    let recordedEnd: [Node, number] | null = null;
    const docStub = {
      createRange: () => ({
        setStart: (node: Node, offset: number) => {
          recordedStart = [node, offset];
        },
        setEnd: (node: Node, offset: number) => {
          recordedEnd = [node, offset];
        },
      }),
    } as unknown as Document;

    const range = createDomRange(
      docStub,
      [
        { node: textA, start: 0, end: 6 },
        { node: textB, start: 6, end: 12 },
      ],
      2,
      11
    );
    expect(range).not.toBeNull();
    expect(recordedStart).toEqual([textA, 2]);
    expect(recordedEnd).toEqual([textB, 5]);
  });
});

describe("read-aloud quoted prompt formatting", () => {
  it("clamps long selections to fit within QUESTION_MAX", () => {
    const prompt = buildQuotedQuestion("Explain this clearly: ", "word ".repeat(200));
    expect(prompt.length).toBeLessThanOrEqual(500);
    expect(prompt.startsWith('Explain this clearly: "')).toBe(true);
    expect(prompt.endsWith('…"')).toBe(true);
  });

  it("returns fallback when quote is empty", () => {
    expect(buildQuotedQuestion("Explain this clearly: ", "   ")).toContain("main idea");
  });

  it("formats no-spoiler activity hints and checkpoint summaries", () => {
    expect(buildActivityHintPrompt("Quiz", "Pick the right cache policy.")).toContain("WITHOUT giving away the answer");
    expect(buildActivityHintPrompt("Predict")).toContain("Predict activity");
    expect(buildCheckpointSummaryPrompt("Retries", "Exponential backoff spaces retries.")).toContain(
      'Summarize the key takeaway from "Retries"'
    );
  });
});

describe("read-aloud guided checkpoint resolution", () => {
  it("resolves explicit and auto checkpoint actions cleanly", () => {
    expect(resolveGuidedAction("auto", "quiz")).toBe("quiz");
    expect(resolveGuidedAction("auto", "summarize")).toBe("summarize");
    expect(resolveGuidedAction("auto", "unexpected")).toBe("explain");
    expect(resolveGuidedAction("voice", "quiz")).toBe("voice");
    expect(resolveGuidedAction("pause-only", "explain")).toBe("pause-only");
  });

  it("infers section suggested action from length and causal cues", () => {
    expect(inferSectionSuggestedAction(6, "Point one. Point two. Point three.")).toBe("summarize");
    expect(inferSectionSuggestedAction(2, "Using a queue prevents thundering herds because traffic is buffered.")).toBe(
      "quiz"
    );
    expect(inferSectionSuggestedAction(2, "Load balancers sit in front of application servers.")).toBe("explain");
  });
});

describe("teacher voice scripts for quiz and checkpoints", () => {
  const sampleQ = {
    id: "pq1",
    quizType: "multiple" as const,
    prompt: "Which **patterns** improve `resilience`?",
    options: [
      { id: "a", label: "Exponential backoff" },
      { id: "b", label: "Busy waiting" },
      { id: "c", label: "Jitter" },
    ],
  };

  it("formats spoken quiz questions with intro, choice letters, and stripped markdown", () => {
    const speech = buildPracticeQuizQuestionSpeech(sampleQ, 0, 3, true, "Retries");
    expect(speech).toContain("Here is a quick check on Retries.");
    expect(speech).toContain("Question 1 of 3: Which patterns improve resilience?");
    expect(speech).toContain("Select all that apply.");
    expect(speech).toContain("Option A: Exponential backoff.");
    expect(speech).toContain("Option C: Jitter.");

    const endedWithPeriod = buildPracticeQuizQuestionSpeech(
      {
        id: "pq2",
        quizType: "single",
        prompt: "What happens?",
        options: [{ id: "a", label: "It replays the stored response." }],
      },
      0,
      1,
      false
    );
    expect(endedWithPeriod).toContain("Option A: It replays the stored response.");
    expect(endedWithPeriod).not.toContain("..");
  });

  it("formats spoken feedback naming the right options on misses", () => {
    const wrong = buildPracticeQuizFeedbackSpeech(sampleQ, {
      id: "pq1",
      selected: ["b"],
      isCorrect: false,
      correctOptionIds: ["a", "c"],
      explanation: "Combine backoff with jitter.",
    });
    expect(wrong).toContain("Not quite.");
    expect(wrong).toContain("Option A: Exponential backoff; Option C: Jitter.");
    expect(wrong).toContain("Combine backoff with jitter.");

    const right = buildPracticeQuizFeedbackSpeech(sampleQ, {
      id: "pq1",
      selected: ["a", "c"],
      isCorrect: true,
      correctOptionIds: ["a", "c"],
      explanation: "Great.",
    });
    expect(right).toContain("Nice job, that's right.");
    expect(right).not.toContain("Option A");
  });

  it("builds quiz score summaries and checkpoint cues", () => {
    expect(buildPracticeQuizSummarySpeech(2, 3, [sampleQ], [])).toContain("You scored 2 out of 3.");
    expect(buildCheckpointPauseSpeech("Caching")).toContain("We just finished Caching.");
    expect(buildActivityPauseSpeech("Predict")).toContain("Predict check on the page");
  });
});

describe("CloudTtsCache prefetching and LRU cache", () => {
  function okAudioResponse(tag: string) {
    return new Response(new Blob([tag], { type: "audio/mpeg" }), { status: 200 });
  }

  it("evicts the least-recently-used clip after getCached refreshes recency", async () => {
    let calls = 0;
    const cache = new CloudTtsCache({
      maxClips: 2,
      fetchImpl: async (_url, init) => {
        calls++;
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { text: string };
        return okAudioResponse(parsed.text);
      },
    });

    await cache.prefetch("First sentence.");
    await cache.prefetch("Second sentence.");
    expect(cache.getCached("First sentence.")).not.toBeNull();

    await cache.prefetch("Third sentence.");
    expect(cache.getCached("First sentence.")).not.toBeNull();
    expect(cache.getCached("Second sentence.")).toBeNull();
    expect(cache.getCached("Third sentence.")).not.toBeNull();
    expect(calls).toBe(3);
  });

  it("deduplicates and promotes an in-flight prefetch when foreground playback catches up", async () => {
    let calls = 0;
    let capturedSignal: AbortSignal | undefined;
    let resolveFetch!: (res: Response) => void;

    const cache = new CloudTtsCache({
      fetchImpl: (_url, init) => {
        calls++;
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      },
    });

    const prefetchPromise = cache.prefetch("Upcoming sentence.");
    const foregroundPromise = cache.fetchForeground("Upcoming sentence.");

    cache.abortPrefetches();
    expect(capturedSignal?.aborted).toBe(false);

    resolveFetch(okAudioResponse("promoted"));
    await expect(prefetchPromise).resolves.toBe(true);
    const blob = await foregroundPromise;
    expect(await blob.text()).toBe("promoted");
    expect(calls).toBe(1);
  });

  it("cancels speculative prefetches cleanly and aborts foreground on abortAll", async () => {
    const signals: AbortSignal[] = [];
    const cache = new CloudTtsCache({
      fetchImpl: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal) {
            signals.push(signal);
            signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          }
        }),
    });

    const specPromise = cache.prefetch("Speculative.");
    cache.abortPrefetches();
    expect(signals[0]?.aborted).toBe(true);
    await expect(specPromise).resolves.toBe(false);

    const fgPromise = cache.fetchForeground("Foreground.");
    cache.abortAll();
    expect(signals[1]?.aborted).toBe(true);
    await expect(fgPromise).rejects.toThrow();
  });

  it("applies a cooldown after 429 rate limits before allowing further prefetches", async () => {
    let nowMs = 10_000;
    let calls = 0;
    const cache = new CloudTtsCache({
      cooldownMs: 30_000,
      now: () => nowMs,
      fetchImpl: async () => {
        calls++;
        if (calls === 1) {
          return new Response(JSON.stringify({ error: { message: "Rate limited" } }), { status: 429 });
        }
        return okAudioResponse("ok");
      },
    });

    await expect(cache.prefetch("Sentence one.")).resolves.toBe(false);
    await expect(cache.prefetch("Sentence two.")).resolves.toBe(false);
    expect(calls).toBe(1);

    nowMs += 30_001;
    await expect(cache.prefetch("Sentence three.")).resolves.toBe(true);
    expect(calls).toBe(2);
  });

  it("parses Edorax error envelopes and stops further prefetches on permanent 501 errors until cleared", async () => {
    let nowMs = 10_000;
    let calls = 0;
    const cache = new CloudTtsCache({
      now: () => nowMs,
      fetchImpl: async () => {
        calls++;
        if (calls === 1) {
          return new Response(
            JSON.stringify({
              success: false,
              message: "Server TTS is not configured.",
              code: "TTS_NOT_CONFIGURED",
            }),
            { status: 501 }
          );
        }
        return okAudioResponse("configured");
      },
    });

    await expect(cache.fetchForeground("First sentence.")).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof CloudTtsError &&
        err.status === 501 &&
        err.code === "TTS_NOT_CONFIGURED" &&
        err.permanent === true &&
        err.message.includes("Server TTS is not configured.")
      );
    });

    await expect(cache.prefetch("Second sentence.")).resolves.toBe(false);
    nowMs += 60_000;
    await expect(cache.prefetch("Third sentence.")).resolves.toBe(false);
    expect(calls).toBe(1);

    cache.clear();
    await expect(cache.prefetch("Fourth sentence.")).resolves.toBe(true);
    expect(calls).toBe(2);
  });

  it("preserves a matching in-flight prefetch on abortAllExcept while aborting other requests", async () => {
    let calls = 0;
    const signals: Record<string, AbortSignal> = {};
    const resolvers: Record<string, (res: Response) => void> = {};

    const cache = new CloudTtsCache({
      fetchImpl: (_url, init) => {
        calls++;
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { text: string };
        if (init?.signal) signals[parsed.text] = init.signal;
        return new Promise<Response>((resolve, reject) => {
          resolvers[parsed.text] = resolve;
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError"))
          );
        });
      },
    });

    const keepPromise = cache.prefetch("Next sentence.");
    const dropPromise = cache.prefetch("Later sentence.");
    cache.abortAllExcept("Next sentence.");

    expect(signals["Next sentence."]?.aborted).toBe(false);
    expect(signals["Later sentence."]?.aborted).toBe(true);

    const fgPromise = cache.fetchForeground("Next sentence.");
    resolvers["Next sentence."]!(okAudioResponse("promoted-clip"));

    await expect(keepPromise).resolves.toBe(true);
    await expect(dropPromise).resolves.toBe(false);
    expect(await (await fgPromise).text()).toBe("promoted-clip");
    expect(calls).toBe(2);
  });

  it("filters browser voices to English only and removes em dashes from cloud voice labels", () => {
    const filtered = filterEnglishVoices([
      { name: "English US", lang: "en-US" },
      { name: "French FR", lang: "fr-FR" },
      { name: "English UK", lang: "en-GB" },
      { name: "Spanish ES", lang: "es-ES" },
      { name: "Generic EN", lang: "en" },
      { name: "Urdu PK", lang: "ur-PK" },
    ]);
    expect(filtered.map((v) => v.lang)).toEqual(["en-US", "en-GB", "en"]);
    for (const opt of CLOUD_VOICE_OPTIONS) {
      expect(opt.label).not.toContain("—");
    }
  });

  it("partitions cached clips per voiceName and model and forwards both in POST body", async () => {
    const sentBodies: Array<{ text: string; voiceName?: string; model?: string }> = [];
    const cache = new CloudTtsCache({
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          text: string;
          voiceName?: string;
          model?: string;
        };
        sentBodies.push(body);
        return okAudioResponse(`audio-${body.voiceName ?? "default"}-${body.model ?? "default"}`);
      },
    });

    const koreBlob = await cache.fetchForeground("Sample line.", "Kore", "gemini-2.5-flash-preview-tts");
    const proBlob = await cache.fetchForeground("Sample line.", "Kore", "gemini-2.5-pro-preview-tts");
    const aoedeBlob = await cache.fetchForeground("Sample line.", "Aoede", "gemini-2.5-pro-preview-tts");
    expect(await koreBlob.text()).toBe("audio-Kore-gemini-2.5-flash-preview-tts");
    expect(await proBlob.text()).toBe("audio-Kore-gemini-2.5-pro-preview-tts");
    expect(await aoedeBlob.text()).toBe("audio-Aoede-gemini-2.5-pro-preview-tts");
    expect(sentBodies).toEqual([
      { text: "Sample line.", voiceName: "Kore", model: "gemini-2.5-flash-preview-tts" },
      { text: "Sample line.", voiceName: "Kore", model: "gemini-2.5-pro-preview-tts" },
      { text: "Sample line.", voiceName: "Aoede", model: "gemini-2.5-pro-preview-tts" },
    ]);

    const cachedPro = cache.getCached("Sample line.", "Kore", "gemini-2.5-pro-preview-tts");
    expect(cachedPro).not.toBeNull();
    expect(await cachedPro!.text()).toBe("audio-Kore-gemini-2.5-pro-preview-tts");
  });
});

describe("sliding-window checkpoint planning", () => {
  it("selects initial 80-sentence windows and skips short chapters", () => {
    expect(selectCheckpointWindow(3, 0)).toBeNull();
    expect(selectCheckpointWindow(150, 0)).toEqual({ start: 0, end: 80 });
    expect(selectCheckpointWindow(150, 149)).toBeNull();
  });

  it("triggers lookahead 20 sentences before window end and recovers from mid-chapter jumps", () => {
    const planned = [{ start: 0, end: 80 }];
    expect(
      getNextUnplannedWindowStart({ currentIndex: 50, totalSentences: 150, plannedRanges: planned })
    ).toBeNull();
    expect(
      getNextUnplannedWindowStart({ currentIndex: 60, totalSentences: 150, plannedRanges: planned })
    ).toBe(80);
    expect(
      getNextUnplannedWindowStart({ currentIndex: 130, totalSentences: 150, plannedRanges: planned })
    ).toBe(130);
  });

  it("merges windows in ascending order without overlapping sentence ranges", () => {
    const merged = mergeCheckpointPlans(
      [
        { startSentenceIndex: 0, stopAfterSentenceIndex: 5, topic: "Intro", suggestedAction: "explain" },
        { startSentenceIndex: 6, stopAfterSentenceIndex: 12, topic: "Queues", suggestedAction: "quiz" },
      ],
      [
        { startSentenceIndex: 8, stopAfterSentenceIndex: 12, topic: "Queues v2", suggestedAction: "summarize" },
        { startSentenceIndex: 10, stopAfterSentenceIndex: 18, topic: "Caching", suggestedAction: "explain" },
      ]
    );
    expect(merged).toEqual([
      { startSentenceIndex: 0, stopAfterSentenceIndex: 5, topic: "Intro", suggestedAction: "explain" },
      { startSentenceIndex: 8, stopAfterSentenceIndex: 12, topic: "Queues v2", suggestedAction: "summarize" },
      { startSentenceIndex: 13, stopAfterSentenceIndex: 18, topic: "Caching", suggestedAction: "explain" },
    ]);
  });
});

describe("voice teach-back snooze and speech helpers", () => {
  it("tracks voice snooze window and falls back from voice to quiz while active", () => {
    const now = 1_000_000;
    const until = now + 45 * 60_000;
    expect(isVoiceSnoozed(until, now)).toBe(true);
    expect(formatVoiceSnoozeRemaining(until, now)).toBe("45m left");
    expect(resolveGuidedAction("voice", "explain", until, now)).toBe("quiz");

    expect(isVoiceSnoozed(until, until + 1)).toBe(false);
    expect(formatVoiceSnoozeRemaining(until, until + 1)).toBe("");
    expect(resolveGuidedAction("voice", "explain", until, until + 1)).toBe("voice");
  });

  it("formats teach-back spoken feedback with verdict and missed point", () => {
    expect(
      buildTeachBackFeedbackSpeech({
        verdict: "partial",
        feedback: "Good intuitive explanation of retries.",
        missedPoint: "Remember to add random jitter.",
      })
    ).toBe("Good start, almost there. Good intuitive explanation of retries. Key detail to add: Remember to add random jitter.");

    expect(
      buildTeachBackFeedbackSpeech({
        verdict: "strong",
        feedback: "Clear and complete explanation.",
      })
    ).toBe("Strong explanation. Clear and complete explanation.");
  });
});

describe("PrefetchStore and checkpoint prompt helpers", () => {
  it("formats identical explain prompts and pads short teach-back excerpts", () => {
    expect(buildCheckpointExplainPrompt("Queues", "Queues decouple producers from consumers.")).toContain(
      'We just finished "Queues".'
    );
    expect(buildTeachBackExcerpt("Hi", "").length).toBeGreaterThanOrEqual(10);
  });

  it("promotes in-flight prefetches, enforces consume semantics, and evicts LRU entries", async () => {
    const store = new PrefetchStore<string>(2);

    let resolveA!: (val: string) => void;
    let signalA: AbortSignal | undefined;
    const pA = store.prefetch("k1", (signal) => {
      signalA = signal;
      return new Promise<string>((resolve) => {
        resolveA = resolve;
      });
    });

    const promoted = store.consumeOrWait("k1", { consume: true });
    expect(promoted).not.toBeNull();
    store.abortPrefetches();
    expect(signalA?.aborted).toBe(false);

    resolveA("answer-1");
    await expect(pA).resolves.toBe("answer-1");
    await expect(promoted!).resolves.toBe("answer-1");
    expect(store.getCached("k1", { consume: false })).toBeNull();

    await store.prefetch("k2", async () => "v2");
    expect(store.has("k2")).toBe(true);
    await store.prefetch("k3", async () => "v3");
    await expect(store.consumeOrWait("k2", { consume: false })).resolves.toBe("v2");
    await store.prefetch("k4", async () => "v4");
    expect(store.getCached("k2", { consume: false })).toBe("v2");
    expect(store.getCached("k3", { consume: false })).toBeNull();
    expect(store.has("k3")).toBe(false);
  });

  it("resolves chapter-end wrap-up actions including 3/5-question quizzes and snooze downgrades", () => {
    const now = 2_000_000;
    const snoozed = now + 30 * 60_000;

    expect(resolveChapterEndAction("quiz-3")).toEqual({ resolvedAction: "quiz", quizCount: 3 });
    expect(resolveChapterEndAction("quiz-5")).toEqual({ resolvedAction: "quiz", quizCount: 5 });
    expect(resolveChapterEndAction("summarize")).toEqual({ resolvedAction: "summarize" });
    expect(resolveChapterEndAction("pause-only")).toEqual({ resolvedAction: "pause-only" });
    expect(resolveChapterEndAction("none")).toBeNull();

    expect(resolveChapterEndAction("voice", 0, now)).toEqual({ resolvedAction: "voice" });
    expect(resolveChapterEndAction("live-call", 0, now)).toEqual({ resolvedAction: "live-call" });

    expect(resolveChapterEndAction("voice", snoozed, now)).toEqual({ resolvedAction: "quiz", quizCount: 3 });
    expect(resolveChapterEndAction("live-call", snoozed, now)).toEqual({ resolvedAction: "quiz", quizCount: 3 });

    expect(buildChapterEndSummaryPrompt()).toContain("finished this chapter");
  });

  it("stops active snippet speech on pause, dismissCheckpoint, and resume", () => {
    const cancelSpy = vi.fn();
    const speakSpy = vi.fn();
    const fakeSpeechSynthesis = {
      getVoices: () => [],
      speak: speakSpy,
      cancel: cancelSpy,
      pause: vi.fn(),
      resume: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    class FakeUtterance {
      text: string;
      rate = 1;
      pitch = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    vi.stubGlobal("window", {
      speechSynthesis: fakeSpeechSynthesis,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    });
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    try {
      const states: ReadAloudState[] = [];
      const ctrl = new ChapterSpeechController(
        { ...DEFAULT_READ_ALOUD_SETTINGS, engine: "browser" },
        (next) => states.push(next)
      );

      ctrl.speakSnippet("Question 1 of 3: Why use timeouts?");
      expect(ctrl.getState().speakingSnippet).toBe(true);
      expect(speakSpy).toHaveBeenCalledTimes(1);

      // Pause while idle/paused with active snippet must stop the snippet speech cleanly.
      ctrl.pause();
      expect(ctrl.getState().speakingSnippet).toBe(false);
      expect(cancelSpy).toHaveBeenCalled();

      // Dismissing checkpoint while a cue/Q&A snippet is active stops audio and clears speakingSnippet.
      cancelSpy.mockClear();
      (ctrl as unknown as { state: ReadAloudState }).state.pausedForCheckpoint = {
        id: "ckpt-1",
        kind: "chapter-end",
        heading: "Timeouts",
        excerpt: "Excerpt",
        sentenceIndex: 0,
        suggestedAction: "quiz",
        resolvedAction: "quiz",
        displayMode: "modal",
      };
      ctrl.speakSnippet("Question 2 of 3");
      expect(ctrl.getState().speakingSnippet).toBe(true);
      ctrl.dismissCheckpoint();
      expect(ctrl.getState().pausedForCheckpoint).toBeNull();
      expect(ctrl.getState().speakingSnippet).toBe(false);
      expect(cancelSpy).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
