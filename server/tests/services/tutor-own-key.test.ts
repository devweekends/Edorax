import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/db/prisma.js";
import { chapterQuestionStatus, streamAnswerAboutChapter, askAboutChapter } from "../../src/services/ai/chapter-qa/service.js";
import { generateChapterDiagram } from "../../src/services/ai/chapter-qa/diagram.js";
import { planChapterCheckpoints } from "../../src/services/ai/chapter-qa/checkpoints.js";
import { generatePracticeQuiz } from "../../src/services/ai/chapter-qa/practice-quiz.js";
import { generateChapterTeachBackPrompt } from "../../src/services/ai/chapter-qa/teach-back.js";
import { remainingToday, reserveQuestion } from "../../src/services/ai/chapter-qa/usage.js";
import { encryptSecret } from "../../src/services/ai/credential-crypto.js";
import type { SessionUser } from "../../src/types/auth.js";

// The Tutor on a learner's own key, with a real database. Only the access checks and the provider are faked:
// the platform has no key here, so an answer can only come from the learner's.

vi.mock("../../src/services/enrollment/api-learn-access.js", () => ({
  requireBlockSubmissionAccess: vi.fn(async () => ({ id: "enrollment-own-key", variantSlug: null })),
}));
vi.mock("../../src/services/progress/gate.js", () => ({
  ChapterLockedError: class extends Error {},
  assertChapterUnlocked: vi.fn(async () => undefined),
}));

const tag = `own-key-${Date.now()}`;
const KEY = Buffer.alloc(32, 7);
const TEXT = "A receipt keeps the checkout price. Prices change over time, so copy them to the order.";

describe("the Tutor on the learner's own key", () => {
  let courseId = "";
  let chapterId = "";
  let withKey: SessionUser;
  let withoutKey: SessionUser;
  const savedLimit = env.LEARNER_QA_DAILY_LIMIT;

  function provider(status: number, content = "The order keeps the price.") {
    return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status })
    );
  }
  const deps = (fetchImpl: ReturnType<typeof provider>) => ({ fetchImpl: fetchImpl as unknown as typeof fetch, encryptionKey: KEY });
  const rows = (userId: string) => prisma.learnerQuestion.findMany({ where: { userId } });

  beforeAll(async () => {
    const make = (name: string) =>
      prisma.user.create({ data: { email: `${name}-${tag}@test.local`, name, role: "MENTEE" } }) as unknown as Promise<SessionUser>;
    withKey = await make("with");
    withoutKey = await make("without");
    await prisma.aiCredential.create({
      data: { userId: withKey.id, provider: "OPENROUTER", lastFour: "mine", model: "learner/model", ...encryptSecret("sk-learner-mine", KEY, withKey.id) },
    });
    courseId = (await prisma.course.create({ data: { slug: tag, title: "Orders", description: "x", mentorId: withoutKey.id } })).id;
    chapterId = (
      await prisma.chapter.create({
        data: { courseId, slug: "prices", title: "Prices", order: 1, source: TEXT, publishedAt: new Date() },
      })
    ).id;
  });
  afterEach(async () => {
    env.LEARNER_QA_DAILY_LIMIT = savedLimit;
    await prisma.learnerQuestion.deleteMany({ where: { userId: { in: [withKey.id, withoutKey.id] } } });
  });
  afterAll(async () => {
    await prisma.course.deleteMany({ where: { id: courseId } });
    await prisma.user.deleteMany({ where: { id: { in: [withKey.id, withoutKey.id] } } });
  });

  it("opens the Tutor for a learner with a key, even when the platform has none", async () => {
    expect(await chapterQuestionStatus(chapterId, withKey)).toMatchObject({ available: true, ownKey: true, canUseOwnKey: true });
    expect(await chapterQuestionStatus(chapterId, withoutKey)).toMatchObject({ available: false, ownKey: false });
  });

  it("asks with the learner's key and model, and marks the question", async () => {
    const fetchImpl = provider(200);
    const result = await askAboutChapter({ chapterId, user: withKey, question: "Why copy the price?" }, deps(fetchImpl));
    expect(result.answer).toBe("The order keeps the price.");
    const init = fetchImpl.mock.calls[0]![1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-learner-mine");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "learner/model" });
    expect(await rows(withKey.id)).toMatchObject([{ ownKey: true, model: "learner/model" }]);
  });

  it("uses the learner's key for quizzes, diagrams, guided stops and spoken recall", async () => {
    const calls = [
      (d: ReturnType<typeof deps>) => generatePracticeQuiz({ chapterId, user: withKey }, d),
      (d: ReturnType<typeof deps>) => generateChapterDiagram({ chapterId, user: withKey }, d),
      (d: ReturnType<typeof deps>) =>
        planChapterCheckpoints({ chapterId, user: withKey, sentences: TEXT.split(/(?<=\.) /).map((text, index) => ({ index, text })) }, d),
      (d: ReturnType<typeof deps>) => generateChapterTeachBackPrompt({ chapterId, user: withKey, excerpt: TEXT }, d),
    ];
    for (const call of calls) {
      const fetchImpl = provider(402);
      // Out of credit on the learner's own account: they are told, and nothing is counted.
      await expect(call(deps(fetchImpl))).rejects.toMatchObject({ code: "AI_OUT_OF_CREDIT", statusCode: 402 });
      expect((fetchImpl.mock.calls[0]![1]!.headers as Record<string, string>).Authorization).toBe("Bearer sk-learner-mine");
    }
    expect(await rows(withKey.id)).toEqual([]);
  });

  it("says what is wrong with the key when a streamed answer fails", async () => {
    let text = "";
    const streamed = await streamAnswerAboutChapter({ chapterId, user: withKey, question: "Why copy the price?" }, deps(provider(401)));
    await streamed.run((chunk) => (text += chunk));
    expect(text).toMatch(/did not accept this key/);
    expect(text).not.toContain("sk-learner-mine");
  });

  it("has no daily limit on the learner's key, and keeps those questions out of the platform's count", async () => {
    env.LEARNER_QA_DAILY_LIMIT = 2;
    const reserve = (user: SessionUser, ownKey: boolean) => reserveQuestion({ userId: user.id, courseId, chapterId, ownKey });
    for (let i = 0; i < 4; i++) await reserve(withKey, true);
    expect(await remainingToday(withKey.id, { ownKey: true })).toEqual({ remaining: 2, dailyLimit: 2 });
    expect(await remainingToday(withKey.id)).toEqual({ remaining: 2, dailyLimit: 2 });
    await reserve(withoutKey, false);
    await reserve(withoutKey, false);
    await expect(reserve(withoutKey, false)).rejects.toMatchObject({ statusCode: 429 });
  });

  it("still stops a page that asks far too fast", async () => {
    for (let i = 0; i < 20; i++) await reserveQuestion({ userId: withKey.id, courseId, chapterId, ownKey: true });
    await expect(reserveQuestion({ userId: withKey.id, courseId, chapterId, ownKey: true })).rejects.toMatchObject({ statusCode: 429 });
  });
});
