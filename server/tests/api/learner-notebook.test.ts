import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { createCourseFixture } from "../helpers/fixtures.js";

const app = createApp();
let fx: Awaited<ReturnType<typeof createCourseFixture>>;
let codePassBlockId = "";
let codeFailBlockId = "";
let openBlockId = "";
let predictBlockId = "";
let testBlockId = "";
let shellLabSlug = "";

beforeAll(async () => {
  fx = await createCourseFixture();
  const t = fx.tag;
  shellLabSlug = `nb-lab-${t}`;

  const [codePassBlock, codeFailBlock, openBlock, predictBlock, testBlock] = await Promise.all([
    prisma.block.create({
      data: {
        id: `blk-code-ok-${t}`,
        chapterId: fx.chapterA.id,
        type: "CODE",
        order: 10,
        config: {
          mode: "implement",
          language: "javascript",
          prompt: "Return x * 2",
          filename: "double.js",
          starterCode: "module.exports = (x) => x;",
          solution: "module.exports = (x) => x * 2;",
          tests: [{ name: "doubles", code: "if (fn(3) !== 6) throw new Error();" }],
        },
      },
    }),
    prisma.block.create({
      data: {
        id: `blk-code-fail-${t}`,
        chapterId: fx.chapterA.id,
        type: "CODE",
        order: 11,
        config: {
          mode: "implement",
          language: "javascript",
          prompt: "Failing challenge",
          starterCode: "",
          tests: [{ name: "checks", code: "throw new Error();" }],
        },
      },
    }),
    prisma.block.create({
      data: {
        id: `blk-open-${t}`,
        chapterId: fx.chapterA.id,
        type: "OPEN_QUESTION",
        order: 12,
        config: {
          prompt: "Why use an index?",
          rubric: "SECRET RUBRIC DO NOT LEAK",
          sampleAnswer: "SECRET SAMPLE ANSWER",
        },
      },
    }),
    prisma.block.create({
      data: {
        id: `blk-pred-${t}`,
        chapterId: fx.chapterA.id,
        type: "PREDICT",
        order: 13,
        config: {
          prompt: "What happens next?",
          options: [
            { id: "opt1", label: "Cache hit" },
            { id: "opt2", label: "Cache miss" },
          ],
          correctOptionId: "opt1",
          explanation: "Warm entries stay cached.",
        },
      },
    }),
    prisma.block.create({
      data: {
        id: `blk-test-${t}`,
        chapterId: fx.chapterA.id,
        type: "TEST",
        order: 14,
        config: {
          prompt: "Should stay excluded",
          options: [{ id: "a", label: "A" }],
          correctOptionIds: ["a"],
        },
      },
    }),
  ]);

  codePassBlockId = codePassBlock.id;
  codeFailBlockId = codeFailBlock.id;
  openBlockId = openBlock.id;
  predictBlockId = predictBlock.id;
  testBlockId = testBlock.id;

  // Passed quiz & test responses must remain excluded
  await prisma.response.createMany({
    data: [
      {
        blockId: fx.quizBlock.id,
        userId: fx.learner.id,
        enrollmentId: fx.enrollment.id,
        attempt: 1,
        status: "AUTO_GRADED",
        payload: { selectedOptionIds: ["a"] },
        score: 1,
        maxScore: 1,
        isCorrect: true,
      },
      {
        blockId: testBlockId,
        userId: fx.learner.id,
        enrollmentId: fx.enrollment.id,
        attempt: 1,
        status: "AUTO_GRADED",
        payload: { selectedOptionIds: ["a"] },
        score: 1,
        maxScore: 1,
        isCorrect: true,
      },
      // Old failed attempt + newer passing attempt on codePassBlock
      {
        blockId: codePassBlockId,
        userId: fx.learner.id,
        enrollmentId: fx.enrollment.id,
        attempt: 1,
        status: "AUTO_GRADED",
        payload: { source: "module.exports = (x) => x;" },
        score: 0,
        maxScore: 1,
        isCorrect: false,
      },
      {
        blockId: codePassBlockId,
        userId: fx.learner.id,
        enrollmentId: fx.enrollment.id,
        attempt: 2,
        status: "AUTO_GRADED",
        payload: { source: "module.exports = (x) => x * 2;" },
        score: 1,
        maxScore: 1,
        isCorrect: true,
      },
      // Failed-only code block must be omitted
      {
        blockId: codeFailBlockId,
        userId: fx.learner.id,
        enrollmentId: fx.enrollment.id,
        attempt: 1,
        status: "AUTO_GRADED",
        payload: { source: "bad code" },
        score: 0,
        maxScore: 1,
        isCorrect: false,
      },
      {
        blockId: predictBlockId,
        userId: fx.learner.id,
        enrollmentId: fx.enrollment.id,
        attempt: 1,
        status: "AUTO_GRADED",
        payload: { selected: "opt1" },
        score: 1,
        maxScore: 1,
        isCorrect: true,
      },
    ],
  });

  const openResp = await prisma.response.create({
    data: {
      blockId: openBlockId,
      userId: fx.learner.id,
      enrollmentId: fx.enrollment.id,
      attempt: 1,
      status: "REVIEWED",
      payload: { text: "B-trees narrow range scans." },
      isCorrect: true,
    },
  });
  await prisma.review.create({
    data: {
      responseId: openResp.id,
      reviewerId: fx.mentor.id,
      verdict: "APPROVED",
      feedback: "Clear and accurate!",
    },
  });

  await prisma.headingNote.create({
    data: {
      userId: fx.learner.id,
      chapterId: fx.chapterA.id,
      headingId: "key-takeaways",
      body: "Always verify indexes with EXPLAIN.",
    },
  });

  await prisma.chapter.update({
    where: { id: fx.chapterA.id },
    data: { compiled: `<LearningLog questions={[{"id":"main-lesson","title":"What is the main lesson?"}]} />` },
  });

  await prisma.chapterProgress.create({
    data: {
      enrollmentId: fx.enrollment.id,
      chapterId: fx.chapterA.id,
      status: "COMPLETED",
      learningLog: {
        version: 1,
        answers: {
          "main-lesson": {
            text: "Keep queries sargable.",
            updatedAt: "2026-11-30T10:00:00.000Z",
          },
        },
      },
    },
  });

  await prisma.shellLab.create({
    data: {
      slug: shellLabSlug,
      topic: "linux",
      level: "beginner",
      title: "Fix permissions",
      summary: "Repair script mode.",
      minutes: 10,
      position: 999,
      contentHash: `hash-${t}`,
      data: {
        slug: shellLabSlug,
        topic: "linux",
        level: "beginner",
        title: "Fix permissions",
        summary: "Repair script mode.",
        minutes: 10,
        steps: [
          { id: "chmod", goal: "Make run.sh executable" },
          { id: "verify", goal: "Verify output" },
        ],
      },
    },
  });
  await prisma.shellLabProgress.create({
    data: { userId: fx.learner.id, labSlug: shellLabSlug, steps: ["chmod"] },
  });
});

afterAll(async () => {
  await prisma.shellLabProgress.deleteMany({ where: { userId: fx.learner.id } });
  await prisma.shellLab.deleteMany({ where: { slug: shellLabSlug } });
  await prisma.headingNote.deleteMany({ where: { userId: fx.learner.id } });
  await prisma.response.deleteMany({ where: { userId: fx.learner.id } });
  await prisma.block.deleteMany({
    where: { id: { in: [codePassBlockId, codeFailBlockId, openBlockId, predictBlockId, testBlockId] } },
  });
  await fx.cleanup();
});

describe("GET /api/v1/learner/notebook", () => {
  it("returns solved exercises, written answers, notes, and shell labs while excluding predictions, quizzes/tests, and secrets", async () => {
    const res = await request(app)
      .get("/api/v1/learner/notebook")
      .set("Authorization", `Bearer ${fx.learnerToken}`);
    expect(res.status).toBe(200);
    const items = res.body.data as Array<Record<string, unknown>>;
    const rawJson = JSON.stringify(items);

    // Strictly excludes PREDICT, QUIZ, TEST, and failed-only CODE attempts
    expect(rawJson).not.toContain("bad code");
    expect(rawJson).not.toContain("Should stay excluded");
    expect(rawJson).not.toContain("2 + 2?");
    expect(rawJson).not.toContain("Cache hit");
    expect(rawJson).not.toContain("Warm entries stay cached.");
    expect(items.find((i) => i.kind === "predict")).toBeUndefined();

    // Never leaks server-only block secrets
    expect(rawJson).not.toContain("SECRET RUBRIC");
    expect(rawJson).not.toContain("SECRET SAMPLE ANSWER");
    expect(rawJson).not.toContain("opt1");

    const codeItem = items.find((i) => i.kind === "code");
    expect(codeItem).toMatchObject({
      kind: "code",
      answer: "module.exports = (x) => x * 2;",
      filename: "double.js",
      statusLabel: "Passed",
      blockOrder: 10,
    });
    expect(typeof codeItem?.chapterOrder).toBe("number");

    const openItem = items.find((i) => i.kind === "open_question");
    expect(openItem).toMatchObject({
      kind: "open_question",
      answer: "B-trees narrow range scans.",
      feedback: "Clear and accurate!",
      statusLabel: "Approved",
      blockOrder: 12,
    });
    expect(typeof openItem?.chapterOrder).toBe("number");

    const headingNoteItem = items.find((i) => i.kind === "heading_note" && i.answer === "Always verify indexes with EXPLAIN.");
    expect(headingNoteItem).toBeDefined();
    expect(typeof headingNoteItem?.chapterOrder).toBe("number");

    const learningLogItem = items.find((i) => i.kind === "learning_log" && i.answer === "Keep queries sargable.");
    expect(learningLogItem).toBeDefined();
    expect(typeof learningLogItem?.chapterOrder).toBe("number");
    expect(learningLogItem?.prompt).toBe("What is the main lesson?");

    const labItem = items.find((i) => i.kind === "shell_lab" && i.labSlug === shellLabSlug);
    expect(labItem).toMatchObject({
      title: "Fix permissions",
      statusLabel: "1/2 steps",
      steps: ["Make run.sh executable"],
      labPosition: 999,
    });
  });
});
