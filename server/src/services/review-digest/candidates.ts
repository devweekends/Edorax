import { createHash } from "node:crypto";
import { prisma } from "../../db/prisma.js";
import { Prisma } from "../../generated/prisma/index.js";
import { parseLearningLog } from "../../shared/lib/learning-log.js";
import { extractLearningLogQuestions } from "../progress/reflection.js";
import type { DigestCandidate } from "./types.js";

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function humanizeSlug(slug: string): string {
  const words = slug.replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : slug;
}

function shortHash(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 12);
}

/**
 * Loads personal highlights, heading notes, learning log reflections, approved open questions,
 * and (optionally) passed code exercises for one learner. Excludes QUIZ, TEST, PREDICT, drafts,
 * failed attempts, and archived chapters/courses, and never reads server-only grading secrets.
 */
export async function loadReviewDigestCandidates(
  userId: string,
  options: { includeCode?: boolean } = {},
): Promise<DigestCandidate[]> {
  const includeCode = Boolean(options.includeCode);
  const blockTypes = includeCode ? ["OPEN_QUESTION", "CODE"] as const : ["OPEN_QUESTION"] as const;

  const [highlights, headingNotes, progressLogs, responses] = await Promise.all([
    prisma.chapterHighlight.findMany({
      where: { userId, chapter: { archivedAt: null, course: { status: { not: "ARCHIVED" } } } },
      select: {
        id: true,
        quote: true,
        note: true,
        createdAt: true,
        chapter: {
          select: {
            id: true,
            slug: true,
            title: true,
            course: { select: { slug: true, title: true } },
          },
        },
      },
    }),
    prisma.headingNote.findMany({
      where: { userId, body: { not: "" }, chapter: { archivedAt: null, course: { status: { not: "ARCHIVED" } } } },
      select: {
        id: true,
        headingId: true,
        body: true,
        updatedAt: true,
        chapter: {
          select: {
            id: true,
            slug: true,
            title: true,
            course: { select: { slug: true, title: true } },
          },
        },
      },
    }),
    prisma.chapterProgress.findMany({
      where: {
        enrollment: { userId },
        learningLog: { not: Prisma.DbNull },
        chapter: { archivedAt: null, course: { status: { not: "ARCHIVED" } } },
      },
      select: {
        learningLog: true,
        startedAt: true,
        completedAt: true,
        chapter: {
          select: {
            id: true,
            slug: true,
            title: true,
            source: true,
            compiled: true,
            course: { select: { slug: true, title: true } },
          },
        },
      },
    }),
    prisma.response.findMany({
      where: {
        userId,
        status: { not: "DRAFT" },
        block: { archivedAt: null, type: { in: [...blockTypes] }, chapter: { archivedAt: null, course: { status: { not: "ARCHIVED" } } } },
      },
      orderBy: [{ submittedAt: "desc" }, { attempt: "desc" }],
      select: {
        blockId: true,
        payload: true,
        isCorrect: true,
        submittedAt: true,
        review: { select: { feedback: true, verdict: true } },
        block: {
          select: {
            type: true,
            config: true,
            chapter: {
              select: {
                id: true,
                slug: true,
                title: true,
                course: { select: { slug: true, title: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const candidates: DigestCandidate[] = [];

  for (const h of highlights) {
    const quote = h.quote.trim();
    if (!quote) continue;
    candidates.push({
      itemKey: `hl:${h.id}`,
      kind: "highlight",
      courseSlug: h.chapter.course.slug,
      courseTitle: h.chapter.course.title,
      chapterId: h.chapter.id,
      chapterSlug: h.chapter.slug,
      chapterTitle: h.chapter.title,
      body: quote,
      note: asString(h.note),
      createdAt: h.createdAt,
    });
  }

  for (const n of headingNotes) {
    const body = n.body.trim();
    if (!body) continue;
    candidates.push({
      itemKey: `hnote:${n.id}`,
      kind: "heading_note",
      courseSlug: n.chapter.course.slug,
      courseTitle: n.chapter.course.title,
      chapterId: n.chapter.id,
      chapterSlug: n.chapter.slug,
      chapterTitle: n.chapter.title,
      headingId: n.headingId,
      prompt: humanizeSlug(n.headingId),
      body,
      createdAt: n.updatedAt,
    });
  }

  for (const prog of progressLogs) {
    const parsed = parseLearningLog(prog.learningLog);
    const questionTitles = new Map(
      extractLearningLogQuestions(prog.chapter.compiled ?? prog.chapter.source).map((q) => [q.id, q.title] as const),
    );
    const fallbackAt = prog.completedAt ?? prog.startedAt ?? new Date(0);
    for (const [questionId, entry] of Object.entries(parsed.answers)) {
      const text = entry.text.trim();
      if (!text) continue;
      const entryDate = entry.updatedAt ? new Date(entry.updatedAt) : fallbackAt;
      candidates.push({
        itemKey: `log:${prog.chapter.id}:${shortHash(questionId)}`,
        kind: "learning_log",
        courseSlug: prog.chapter.course.slug,
        courseTitle: prog.chapter.course.title,
        chapterId: prog.chapter.id,
        chapterSlug: prog.chapter.slug,
        chapterTitle: prog.chapter.title,
        prompt: questionTitles.get(questionId) ?? humanizeSlug(questionId),
        body: text,
        createdAt: Number.isNaN(entryDate.getTime()) ? fallbackAt : entryDate,
      });
    }
  }

  const seenBlocks = new Set<string>();
  for (const row of responses) {
    if (seenBlocks.has(row.blockId)) continue;
    const config = asRecord(row.block.config);
    const payload = asRecord(row.payload);
    const chapter = row.block.chapter;

    if (row.block.type === "OPEN_QUESTION") {
      const approved = row.review?.verdict === "APPROVED" || row.isCorrect === true;
      if (!approved) continue;
      const text = asString(payload.text);
      if (!text) continue;
      seenBlocks.add(row.blockId);
      const llm = asRecord(payload.llmFeedback);
      candidates.push({
        itemKey: `open:${row.blockId}`,
        kind: "open_question",
        courseSlug: chapter.course.slug,
        courseTitle: chapter.course.title,
        chapterId: chapter.id,
        chapterSlug: chapter.slug,
        chapterTitle: chapter.title,
        prompt: asString(config.prompt),
        body: text,
        feedback: asString(row.review?.feedback) ?? asString(llm.why),
        createdAt: row.submittedAt,
      });
    } else if (row.block.type === "CODE" && includeCode) {
      if (row.isCorrect !== true) continue;
      const source = asString(payload.source);
      if (!source) continue;
      seenBlocks.add(row.blockId);
      candidates.push({
        itemKey: `code:${row.blockId}`,
        kind: "code",
        courseSlug: chapter.course.slug,
        courseTitle: chapter.course.title,
        chapterId: chapter.id,
        chapterSlug: chapter.slug,
        chapterTitle: chapter.title,
        prompt: asString(config.prompt),
        body: source,
        language: asString(config.language) ?? "javascript",
        createdAt: row.submittedAt,
      });
    }
  }

  return candidates;
}
