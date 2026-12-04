import { prisma } from "../../db/prisma.js";
import { Prisma } from "../../generated/prisma/index.js";
import { parseLearningLog } from "../../shared/lib/learning-log.js";
import { toPublicShellLab } from "../shell-labs-public.js";
import { extractLearningLogQuestions } from "../progress/reflection.js";

export type NotebookItemKind =
  | "code"
  | "open_question"
  | "ai_interview"
  | "capstone"
  | "heading_note"
  | "learning_log"
  | "shell_lab";

export type NotebookSolvedItem = {
  id: string;
  kind: NotebookItemKind;
  title: string;
  prompt: string | null;
  answer: string;
  url: string | null;
  secondaryUrl?: string | null;
  language?: string | null;
  filename?: string | null;
  statusLabel: string;
  statusTone: "ok" | "neutral" | "pending";
  feedback: string | null;
  attempt?: number;
  steps?: string[];
  chapterId: string | null;
  chapterTitle: string | null;
  chapterSlug: string | null;
  courseSlug: string | null;
  courseTitle: string;
  headingId?: string | null;
  labSlug?: string | null;
  moduleOrder?: number | null;
  chapterOrder?: number | null;
  blockOrder?: number | null;
  labPosition?: number | null;
  updatedAt: string;
};

// Strictly excludes QUIZ, TEST, and PREDICT blocks so learner notes focus on exercises,
// written work, notes, and labs rather than quick prediction or multiple-choice quiz drills.
const INCLUDED_BLOCK_TYPES = ["CODE", "OPEN_QUESTION", "AI_INTERVIEW", "CAPSTONE_CHECK"] as const;
const STRICT_PASSED_TYPES = new Set<string>(["CODE"]);

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function humanizeSlug(slug: string): string {
  const words = slug.replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : slug;
}

function formatAiInterviewAnswer(payload: Record<string, unknown>): string {
  const transcript = Array.isArray(payload.transcript) ? payload.transcript : [];
  const candidateLines: string[] = [];
  for (const turn of transcript) {
    const rec = asRecord(turn);
    if (rec.role === "candidate") {
      const text = asString(rec.content);
      if (text) candidateLines.push(text.trim());
    }
  }
  if (candidateLines.length > 0) return candidateLines.join("\n\n");
  const turns = typeof payload.turns === "number" ? payload.turns : 0;
  return turns > 0 ? `${turns} interview turn${turns === 1 ? "" : "s"} completed.` : "Interview completed.";
}

function formatAiInterviewFeedback(payload: Record<string, unknown>): string | null {
  const fb = asRecord(payload.feedback);
  const parts: string[] = [];
  if (Array.isArray(fb.strengths) && fb.strengths.length > 0) {
    const strengths = fb.strengths.filter((s): s is string => typeof s === "string" && s.trim().length > 0);
    if (strengths.length > 0) parts.push(`Strengths: ${strengths.join("; ")}`);
  }
  if (Array.isArray(fb.nextSteps) && fb.nextSteps.length > 0) {
    const next = fb.nextSteps.filter((s): s is string => typeof s === "string" && s.trim().length > 0);
    if (next.length > 0) parts.push(`Next steps: ${next.join("; ")}`);
  }
  return parts.length > 0 ? parts.join("\n") : null;
}

/**
 * Returns a learner's solved code exercises, written answers, reflections, margin notes, and
 * shell labs in newest-first order. Excludes QUIZ, TEST, and PREDICT blocks and never exposes
 * server-only block secrets (rubrics, sample answers, solutions, or test code).
 */
export async function listLearnerNotebookSolvedWork(userId: string): Promise<NotebookSolvedItem[]> {
  const [responses, headingNotes, progressLogs, shellLabRows] = await Promise.all([
    prisma.response.findMany({
      where: {
        userId,
        status: { not: "DRAFT" },
        block: { archivedAt: null, type: { in: [...INCLUDED_BLOCK_TYPES] }, chapter: { archivedAt: null } },
      },
      orderBy: [{ submittedAt: "desc" }, { attempt: "desc" }],
      select: {
        id: true,
        blockId: true,
        attempt: true,
        status: true,
        payload: true,
        isCorrect: true,
        submittedAt: true,
        review: { select: { feedback: true, verdict: true } },
        block: {
          select: {
            id: true,
            type: true,
            order: true,
            config: true,
            chapter: {
              select: {
                id: true,
                title: true,
                slug: true,
                order: true,
                module: { select: { order: true } },
                course: { select: { slug: true, title: true } },
              },
            },
          },
        },
      },
    }),
    prisma.headingNote.findMany({
      where: { userId, body: { not: "" }, chapter: { archivedAt: null } },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        headingId: true,
        body: true,
        updatedAt: true,
        chapter: {
          select: {
            id: true,
            title: true,
            slug: true,
            order: true,
            module: { select: { order: true } },
            course: { select: { slug: true, title: true } },
          },
        },
      },
    }),
    prisma.chapterProgress.findMany({
      where: {
        enrollment: { userId },
        learningLog: { not: Prisma.DbNull },
        chapter: { archivedAt: null },
      },
      select: {
        id: true,
        learningLog: true,
        startedAt: true,
        completedAt: true,
        chapter: {
          select: {
            id: true,
            title: true,
            slug: true,
            order: true,
            source: true,
            compiled: true,
            module: { select: { order: true } },
            course: { select: { slug: true, title: true } },
          },
        },
      },
    }),
    prisma.shellLabProgress.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      select: { labSlug: true, steps: true, updatedAt: true },
    }),
  ]);

  const items: NotebookSolvedItem[] = [];

  // Keep at most one representative response per block.
  const chosenResponses = new Map<string, (typeof responses)[number]>();
  for (const row of responses) {
    if (STRICT_PASSED_TYPES.has(row.block.type)) {
      if (row.isCorrect === true && !chosenResponses.has(row.blockId)) {
        chosenResponses.set(row.blockId, row);
      }
      continue;
    }
    const existing = chosenResponses.get(row.blockId);
    const isPassed = row.isCorrect === true || row.review?.verdict === "APPROVED";
    const existingPassed = existing ? existing.isCorrect === true || existing.review?.verdict === "APPROVED" : false;
    if (!existing || (isPassed && !existingPassed)) {
      chosenResponses.set(row.blockId, row);
    }
  }

  for (const row of chosenResponses.values()) {
    const config = asRecord(row.block.config);
    const payload = asRecord(row.payload);
    const chapter = row.block.chapter;
    const base = {
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      chapterSlug: chapter.slug,
      courseSlug: chapter.course.slug,
      courseTitle: chapter.course.title,
      moduleOrder: chapter.module?.order ?? null,
      chapterOrder: chapter.order,
      blockOrder: row.block.order,
      attempt: row.attempt,
      updatedAt: row.submittedAt.toISOString(),
    };

    switch (row.block.type) {
      case "CODE": {
        const source = asString(payload.source);
        if (!source) break;
        items.push({
          ...base,
          id: `resp:${row.id}`,
          kind: "code",
          title: "Code exercise",
          prompt: asString(config.prompt),
          answer: source,
          url: null,
          language: asString(config.language) ?? "javascript",
          filename: asString(config.filename) ?? "exercise.js",
          statusLabel: "Passed",
          statusTone: "ok",
          feedback: null,
        });
        break;
      }
      case "OPEN_QUESTION": {
        const text = typeof payload.text === "string" ? payload.text.trim() : "";
        const url = asString(payload.url);
        if (!text && !url) break;
        const llm = asRecord(payload.llmFeedback);
        const feedback = row.review?.feedback?.trim() || asString(llm.why) || null;
        const approved = row.review?.verdict === "APPROVED" || row.isCorrect === true;
        const pending = row.status === "SUBMITTED" || row.status === "PENDING_REVIEW";
        items.push({
          ...base,
          id: `resp:${row.id}`,
          kind: "open_question",
          title: "Open question",
          prompt: asString(config.prompt),
          answer: text,
          url,
          statusLabel: approved
            ? "Approved"
            : row.status === "NEEDS_REVISION" || row.review?.verdict === "NEEDS_REVISION"
              ? "Needs revision"
              : pending
                ? "Pending review"
                : "Reviewed",
          statusTone: approved ? "ok" : pending ? "pending" : "neutral",
          feedback,
        });
        break;
      }
      case "AI_INTERVIEW": {
        items.push({
          ...base,
          id: `resp:${row.id}`,
          kind: "ai_interview",
          title: asString(config.title) ?? "AI interview",
          prompt: asString(config.opening),
          answer: formatAiInterviewAnswer(payload),
          url: null,
          statusLabel: typeof payload.turns === "number" ? `${payload.turns} turns` : "Completed",
          statusTone: "ok",
          feedback: formatAiInterviewFeedback(payload),
        });
        break;
      }
      case "CAPSTONE_CHECK": {
        const rubric = asRecord(config.rubric);
        const percent = typeof payload.percent === "number" ? payload.percent : null;
        const commitSha = asString(payload.commitSha);
        const parts: string[] = [];
        if (percent !== null) parts.push(`${percent}% score`);
        if (commitSha) parts.push(`commit ${commitSha.slice(0, 7)}`);
        const completed = payload.completed === true || row.isCorrect === true;
        items.push({
          ...base,
          id: `resp:${row.id}`,
          kind: "capstone",
          title: asString(config.title) ?? asString(rubric.title) ?? "Capstone check",
          prompt: asString(config.intro),
          answer: parts.join(" · ") || "Repository submitted",
          url: asString(payload.repoUrl),
          secondaryUrl: asString(payload.liveUrl),
          statusLabel: completed ? "Passed" : "Submitted",
          statusTone: completed ? "ok" : "pending",
          feedback: row.review?.feedback?.trim() || null,
        });
        break;
      }
      default:
        break;
    }
  }

  for (const note of headingNotes) {
    const body = note.body.trim();
    if (!body) continue;
    items.push({
      id: `hnote:${note.id}`,
      kind: "heading_note",
      title: "Section note",
      prompt: humanizeSlug(note.headingId),
      answer: body,
      url: null,
      statusLabel: "Margin note",
      statusTone: "neutral",
      feedback: null,
      chapterId: note.chapter.id,
      chapterTitle: note.chapter.title,
      chapterSlug: note.chapter.slug,
      courseSlug: note.chapter.course.slug,
      courseTitle: note.chapter.course.title,
      headingId: note.headingId,
      moduleOrder: note.chapter.module?.order ?? null,
      chapterOrder: note.chapter.order,
      blockOrder: null,
      updatedAt: note.updatedAt.toISOString(),
    });
  }

  for (const prog of progressLogs) {
    const parsed = parseLearningLog(prog.learningLog);
    // Show the authored question, not its id ("why-this-one-1").
    const questionTitles = new Map(
      extractLearningLogQuestions(prog.chapter.compiled ?? prog.chapter.source).map((q) => [q.id, q.title] as const)
    );
    const fallbackAt = prog.completedAt?.toISOString() ?? prog.startedAt?.toISOString() ?? new Date(0).toISOString();
    for (const [questionId, entry] of Object.entries(parsed.answers)) {
      const text = entry.text.trim();
      if (!text) continue;
      items.push({
        id: `llog:${prog.id}:${questionId}`,
        kind: "learning_log",
        title: "Learning log",
        prompt: questionTitles.get(questionId) ?? humanizeSlug(questionId),
        answer: text,
        url: null,
        statusLabel: "Reflection",
        statusTone: "neutral",
        feedback: null,
        chapterId: prog.chapter.id,
        chapterTitle: prog.chapter.title,
        chapterSlug: prog.chapter.slug,
        courseSlug: prog.chapter.course.slug,
        courseTitle: prog.chapter.course.title,
        moduleOrder: prog.chapter.module?.order ?? null,
        chapterOrder: prog.chapter.order,
        blockOrder: null,
        updatedAt: entry.updatedAt || fallbackAt,
      });
    }
  }

  if (shellLabRows.length > 0) {
    const slugs = shellLabRows.map((row) => row.labSlug);
    const labs = await prisma.shellLab.findMany({
      where: { slug: { in: slugs } },
      select: { slug: true, position: true, data: true },
    });
    const bySlug = new Map(
      labs.map((lab) => [lab.slug, { pub: toPublicShellLab(asRecord(lab.data)), position: lab.position }] as const),
    );

    for (const row of shellLabRows) {
      if (row.steps.length === 0) continue;
      const entry = bySlug.get(row.labSlug);
      const pub = entry?.pub;
      const passedSet = new Set(row.steps);
      const stepTitles = pub
        ? pub.steps.filter((s) => passedSet.has(s.id)).map((s) => s.goal)
        : row.steps;
      const total = pub?.steps.length ?? row.steps.length;
      const passedCount = row.steps.length;
      items.push({
        id: `lab:${row.labSlug}`,
        kind: "shell_lab",
        title: pub?.title ?? humanizeSlug(row.labSlug),
        prompt: pub?.summary ?? null,
        answer: stepTitles.join("\n"),
        steps: stepTitles,
        url: null,
        statusLabel: total > 0 ? `${passedCount}/${total} steps` : `${passedCount} steps`,
        statusTone: total > 0 && passedCount >= total ? "ok" : "neutral",
        feedback: null,
        chapterId: null,
        chapterTitle: null,
        chapterSlug: null,
        courseSlug: "__shell-labs__",
        courseTitle: "Shell Labs",
        labSlug: row.labSlug,
        moduleOrder: null,
        chapterOrder: null,
        blockOrder: null,
        labPosition: entry?.position ?? null,
        updatedAt: row.updatedAt.toISOString(),
      });
    }
  }

  items.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  return items;
}
