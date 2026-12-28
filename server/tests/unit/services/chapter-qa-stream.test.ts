import { beforeEach, describe, expect, it, vi } from "vitest";

const release = vi.fn(async () => undefined);
const record = vi.fn(async () => undefined);
const reserve = vi.fn(async (_input: unknown) => "row1");
const recordAnswerSpy = vi.fn(async (_id: string, _input: unknown) => undefined);
const resolveParent = vi.fn(async (_input: unknown) => null as string | null);

vi.mock("../../../src/config/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/config/env.js")>();
  return {
    ...actual,
    env: { ...actual.env, LEARNER_QA_MODEL: "claude-haiku-5-5", LEARNER_QA_DAILY_LIMIT: 20, LEARNER_QA_RETENTION_DAYS: 90, ANTHROPIC_API_KEY: "test" },
    learnerQaAvailable: true,
  };
});
vi.mock("../../../src/utils/logger.js", () => ({ logger: { error: vi.fn() } }));
vi.mock("../../../src/db/prisma.js", () => ({
  prisma: {
    aiCredential: { findUnique: vi.fn(async () => null) },
    chapter: {
      findUnique: vi.fn(async () => ({
        id: "ch1",
        title: "Chapter",
        courseId: "c1",
        readerMode: "DEFAULT",
        archivedAt: null,
        publishedAt: new Date(),
        source: "Teaching text.",
        compiled: null,
        course: { title: "Course", familySlug: null, variantFamily: null, assistant: { effort: "medium", guidance: "Be exact.", starters: ["What is this?"] } },
      })),
    },
  },
}));
vi.mock("../../../src/services/enrollment/api-learn-access.js", () => ({ requireBlockSubmissionAccess: vi.fn(async () => ({ id: "e1", variantSlug: null })) }));
vi.mock("../../../src/services/progress/gate.js", () => ({
  ChapterLockedError: class extends Error {},
  assertChapterUnlocked: vi.fn(async () => undefined),
}));
vi.mock("../../../src/services/ai/chapter-qa/usage.js", () => ({
  reserveQuestion: reserve,
  recordTokens: record,
  releaseQuestion: release,
  remainingToday: vi.fn(async () => ({ remaining: 19, dailyLimit: 20 })),
}));
// describeQuestion stays real (it is pure); the two functions that touch the database are stubbed.
vi.mock("../../../src/services/ai/chapter-qa/answer-log.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/services/ai/chapter-qa/answer-log.js")>();
  return { ...actual, recordAnswer: recordAnswerSpy, resolveFollowUpParent: resolveParent };
});

const { STREAM_ERROR_MARK, chapterQuestionStatus, streamAnswerAboutChapter } = await import("../../../src/services/ai/chapter-qa/service.js");

const user = { id: "u1", email: "learner@example.com" } as never;
const usage = { input_tokens: 10, output_tokens: 5 };

/** A stand-in for client.messages.stream: emits the given text pieces, then resolves or rejects. */
function fakeClient(pieces: string[], outcome: { stop_reason?: string } | Error) {
  const stream = vi.fn((params: unknown) => {
    void params;
    const listeners: ((text: string) => void)[] = [];
    return {
      on(event: string, listener: (text: string) => void) {
        if (event === "text") listeners.push(listener);
        return this;
      },
      async finalMessage() {
        for (const piece of pieces) listeners.forEach((listener) => listener(piece));
        if (outcome instanceof Error) throw outcome;
        return { usage, stop_reason: outcome.stop_reason ?? "end_turn", content: [] };
      },
    };
  });
  return { client: { messages: { stream } } as never, stream };
}

async function collect(client: never, previous?: { question: string; answer: string }) {
  const streamed = await streamAnswerAboutChapter({ chapterId: "ch1", user, question: "What is this?", previous }, { client });
  const chunks: string[] = [];
  await streamed.run((chunk) => chunks.push(chunk));
  return { streamed, text: chunks.join("") };
}

beforeEach(() => {
  release.mockClear();
  record.mockClear();
  reserve.mockClear();
  recordAnswerSpy.mockClear();
  resolveParent.mockClear();
  resolveParent.mockResolvedValue(null);
});

describe("streamed chapter answers", () => {
  it("writes the text as it is generated and records the tokens", async () => {
    const { client, stream } = fakeClient(["Hello", " there"], {});
    const { streamed, text } = await collect(client);
    expect(text).toBe("Hello there");
    expect(streamed.remaining).toEqual({ remaining: 19, dailyLimit: 20 });
    expect(record).toHaveBeenCalledWith("row1", { inputTokens: 10, outputTokens: 5 });
    expect(release).not.toHaveBeenCalled();
    expect(stream).toHaveBeenCalledOnce();
  });

  it("sends the course's effort, guidance and the one earlier turn to the model", async () => {
    const { client, stream } = fakeClient(["Ok"], {});
    await collect(client, { question: "Earlier?", answer: "Earlier answer." });
    const params = (stream.mock.calls[0] as unknown[])[0] as { output_config: unknown; thinking?: unknown; system: string; messages: { role: string }[] };
    expect(params.output_config).toEqual({ effort: "medium" });
    expect(params.thinking).toBeUndefined();
    expect(params.system).toContain("Be exact.");
    expect(params.messages.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
  });

  it("keeps the question counted and writes the failure after a late error, without the provider's text", async () => {
    // Text already streamed, so the provider was billing this answer: a late failure must not refund it.
    const { client } = fakeClient(["Half"], new Error("upstream said: secret detail"));
    const { text } = await collect(client);
    expect(text.startsWith("Half" + STREAM_ERROR_MARK)).toBe(true);
    expect(text).not.toContain("secret detail");
    expect(release).not.toHaveBeenCalled();
  });

  it("releases the question when the provider fails before any text", async () => {
    const { client } = fakeClient([], new Error("connection reset"));
    const { text } = await collect(client);
    expect(text.startsWith(STREAM_ERROR_MARK)).toBe(true);
    expect(release).toHaveBeenCalledWith("row1");
  });

  it("keeps the question counted when the model answers with no text", async () => {
    const { client } = fakeClient([], {});
    const { text } = await collect(client);
    expect(text.startsWith(STREAM_ERROR_MARK)).toBe(true);
    expect(release).not.toHaveBeenCalled();
  });

  it("answers a refusal with the friendly decline and keeps the question counted", async () => {
    const { client } = fakeClient([], { stop_reason: "refusal" });
    const { text } = await collect(client);
    expect(text).toMatch(/only help with this chapter/);
    expect(release).not.toHaveBeenCalled();
    // The decline is stored as a decline, so it is not read as a poor answer.
    expect(recordAnswerSpy).toHaveBeenCalledWith("row1", expect.objectContaining({ declined: true, answer: text }));
  });
});

describe("answer quality tracking", () => {
  it("returns the stored exchange id so the learner can rate the answer", async () => {
    const { client } = fakeClient(["Hi"], {});
    const { streamed } = await collect(client);
    expect(streamed.questionId).toBe("row1");
  });

  it("stores the question, its labels and follow-up flag together with the usage row", async () => {
    const { client } = fakeClient(["Ok"], {});
    await collect(client, { question: "Earlier?", answer: "Earlier answer." });
    const input = reserve.mock.calls[0]![0] as { userId: string; chapterId: string; details: Record<string, unknown> };
    expect(input.userId).toBe("u1");
    expect(input.details).toMatchObject({ question: "What is this?", category: "CONCEPT", isFollowUp: true, followUpOfId: null });
    expect(typeof input.details.questionHash).toBe("string");
  });

  it("links a follow-up to the earlier exchange only when the lookup confirms it is the learner's own", async () => {
    resolveParent.mockResolvedValueOnce("earlier-row");
    const { client } = fakeClient(["Ok"], {});
    const streamed = await streamAnswerAboutChapter(
      { chapterId: "ch1", user, question: "What is this?", previous: { question: "Earlier?", answer: "A." }, previousId: "earlier-row" },
      { client }
    );
    await streamed.run(() => undefined);
    expect(resolveParent).toHaveBeenCalledWith({ userId: "u1", chapterId: "ch1", previousId: "earlier-row" });
    expect((reserve.mock.calls[0]![0] as { details: { followUpOfId: string } }).details.followUpOfId).toBe("earlier-row");
  });

  it("records the full answer, the model and a latency after a successful stream", async () => {
    const { client } = fakeClient(["Hello", " there"], {});
    await collect(client);
    expect(recordAnswerSpy).toHaveBeenCalledOnce();
    const [id, details] = recordAnswerSpy.mock.calls[0]!;
    expect(id).toBe("row1");
    expect(details).toMatchObject({ question: "What is this?", answer: "Hello there", model: "claude-haiku-5-5", declined: false });
    expect((details as { latencyMs: number }).latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("does not record an answer when the provider fails before any text", async () => {
    const { client } = fakeClient([], new Error("connection reset"));
    await collect(client);
    expect(recordAnswerSpy).not.toHaveBeenCalled();
  });
});

describe("chapter question status", () => {
  it("returns the course's starters", async () => {
    expect(await chapterQuestionStatus("ch1", user)).toEqual({
      available: true,
      ownKey: false,
      canUseOwnKey: true,
      remaining: 19,
      dailyLimit: 20,
      starters: ["What is this?"],
      retentionDays: 90,
    });
  });
});
