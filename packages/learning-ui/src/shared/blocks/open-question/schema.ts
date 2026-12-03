// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
import { z } from "zod";
import { isSafeSubmissionUrl } from "../../lib/safe-submission-url";

/** Instant BYOK LLM grading for quiz short answers. Default stays mentor review. */
export const OPEN_QUESTION_AUTO_GRADE = ["mentor", "llm"] as const;
export type OpenQuestionAutoGrade = (typeof OPEN_QUESTION_AUTO_GRADE)[number];

/** Wrong attempts before an authored hint is returned with the grade. */
export const DEFAULT_HINT_AFTER_ATTEMPTS = 3;
export const DEFAULT_OPEN_QUESTION_MAX_ATTEMPTS = 3;

export const OpenQuestionConfigSchema = z.object({
  prompt: z.string(),
  minWords: z.number().int().min(0).default(0),
  maxWords: z.number().int().min(1).optional(),
  allowSpeechInput: z.boolean().optional().default(false),
  speechPrimary: z.boolean().optional().default(false),
  submissionMode: z
    .enum(["text", "url", "url_required", "article", "video_demo"])
    .optional()
    .default("text"),
  allowUrl: z.boolean().optional().default(false),
  urlLabel: z.string().optional(),
  urlRequired: z.boolean().optional().default(false),
  urlHint: z.string().optional(),
  /** mentor = human review queue (default). llm = learner BYOK instant grade. */
  autoGrade: z.enum(OPEN_QUESTION_AUTO_GRADE).optional().default("mentor"),
  /**
   * Authored hints for LLM grading. Server-only until a wrong attempt reaches
   * `hintAfterAttempts`; never shipped in the initial block config.
   */
  hints: z.array(z.string().min(1).max(2000)).max(5).optional(),
  /** Wrong attempt number at which the first authored hint is revealed (default 3). */
  hintAfterAttempts: z.number().int().min(1).max(10).optional().default(DEFAULT_HINT_AFTER_ATTEMPTS),
  /** Graded submissions allowed before guided remediation replaces retry. */
  maxAttempts: z.number().int().min(1).max(10).optional().default(DEFAULT_OPEN_QUESTION_MAX_ATTEMPTS),
  /** Chapter slugs offered after a failed attempt so the learner can review source material. */
  reviewChapterSlugs: z.array(z.string().trim().min(1).max(160)).max(5).optional().default([]),
  /**
   * Let the model rewrite `prompt` around the learner's own earlier answers. It runs on the
   * learner's AI key and only when they have one with room left; otherwise the learner sees
   * `prompt` as written, so the authored prompt must stand on its own.
   */
  personalize: z.boolean().optional().default(false),
  /** Chapter slugs whose answers feed the rewrite. Empty means every earlier chapter. */
  personalizeFrom: z.array(z.string().trim().min(1).max(160)).max(10).optional().default([]),
  /** Instructor guidance for the rewrite, e.g. "Name the learner's chosen product and keep it to two sentences." Server-only. */
  personalizeInstructions: z.string().trim().max(1000).optional(),
  rubric: z.string().optional(), // mentor-only, never sent to the client
  sampleAnswer: z.string().optional(), // mentor-only / LLM reference — never sent to the client
});

export type OpenQuestionConfig = z.infer<typeof OpenQuestionConfigSchema>;

// The projection sanitizeBlockConfig() produces for the client — see
// src/mdx/sanitize.ts and docs/09-security.mdx.
export type SanitizedOpenQuestionConfig = Omit<
  OpenQuestionConfig,
  "rubric" | "sampleAnswer" | "hints" | "personalizeInstructions"
> & {
  /**
   * Set when the course turned on AI feedback for a question that is not AI-graded on its own.
   * The answer already counts once sent, so the reader tells the learner they can move on.
   */
  countsOnSubmit?: boolean;
};

/** True when this open question is graded instantly with the learner's OpenRouter key. */
export function isLlmGradedOpenQuestion(config: unknown): boolean {
  if (!config || typeof config !== "object") return false;
  return (config as { autoGrade?: unknown }).autoGrade === "llm";
}

/**
 * Instant LLM grading when the block opts in, or when the course enables auto-grade
 * for text short answers (URL/project submissions stay on the mentor queue).
 */
export function shouldLlmGradeOpenQuestion(
  config: unknown,
  courseAutoGradeOpenQuestions = false,
): boolean {
  if (isLlmGradedOpenQuestion(config)) return true;
  if (!courseAutoGradeOpenQuestions || !config || typeof config !== "object") return false;
  const mode = (config as { submissionMode?: unknown }).submissionMode;
  return mode === undefined || mode === "text";
}

export const OpenQuestionPayloadSchema = z
  .object({
    text: z.string(),
    url: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.url && data.url.trim()) {
      if (!isSafeSubmissionUrl(data.url)) {
        ctx.addIssue({
          code: "custom",
          message: "Use a secure HTTPS URL (HTTP is only allowed for localhost).",
          path: ["url"],
        });
      }
    }
  });

const SUBMISSION_URL_LABELS: Record<string, { label: string; hint: string }> = {
  url: { label: "Link", hint: "Paste a URL (GitHub, docs, Loom, etc.)." },
  url_required: { label: "Link (required)", hint: "Paste the required URL." },
  article: { label: "Article link", hint: "Paste a blog post or doc you read for this topic." },
  video_demo: { label: "Demo video URL", hint: "Paste a Loom, Drive, or YouTube link to your walkthrough." },
};

export function openQuestionUrlPresentation(config: OpenQuestionConfig) {
  const mode = config.submissionMode ?? "text";
  const needsUrl = config.allowUrl || mode !== "text";
  const required = config.urlRequired || mode === "url_required" || mode === "article" || mode === "video_demo";
  const preset = SUBMISSION_URL_LABELS[mode];
  return {
    showUrl: needsUrl,
    urlRequired: required,
    urlLabel: config.urlLabel ?? preset?.label ?? "Link",
    urlHint: config.urlHint ?? preset?.hint,
  };
}

export function validateOpenQuestionPayload(
  config: OpenQuestionConfig,
  payload: z.infer<typeof OpenQuestionPayloadSchema>
): string | null {
  const urlMeta = openQuestionUrlPresentation(config);
  if (urlMeta.urlRequired && !(payload.url?.trim())) {
    return `${urlMeta.urlLabel} is required.`;
  }
  const hasText = payload.text.trim().length > 0;
  const hasUrl = Boolean(payload.url?.trim());

  if (!hasText && !hasUrl) {
    return urlMeta.urlRequired ? `Add the required ${urlMeta.urlLabel.toLowerCase()}.` : "Write an answer or add a link.";
  }

  const skipMinWords = config.speechPrimary && config.allowSpeechInput && hasText;
  if (config.minWords > 0 && hasText && !skipMinWords) {
    const words = payload.text.trim().split(/\s+/).filter(Boolean).length;
    if (words < config.minWords) {
      return `Answer at least ${config.minWords} words.`;
    }
  }

  return null;
}

export type OpenQuestionPayload = z.infer<typeof OpenQuestionPayloadSchema>;

/** Learner answer plus optional LLM feedback stored on Response.payload. */
export type OpenQuestionStoredPayload = OpenQuestionPayload & {
  llmFeedback?: { why: string; hint: string | null; guidance: string | null; attempt: number };
};
