import { QUESTION_MAX } from "@/lib/chapter-question";

/**
 * Formats a quoted prompt for the chapter AI tutor while clamping the quote so
 * the full string stays inside the backend's QUESTION_MAX character limit.
 */
export function buildQuotedQuestion(
  prefix: string,
  quote: string,
  fallback = "Can you explain the main idea of this section in simple words?"
): string {
  const cleaned = quote.replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  const overhead = prefix.length + 2;
  const maxQuote = Math.max(40, QUESTION_MAX - overhead);
  const clipped = cleaned.length > maxQuote ? `${cleaned.slice(0, maxQuote - 1)}…` : cleaned;
  return `${prefix}"${clipped}"`;
}

/** Formats a no-spoiler Socratic hint prompt for an on-page checkpoint or activity. */
export function buildActivityHintPrompt(label: string, promptText?: string): string {
  const cleanPrompt = promptText?.trim() ?? "";
  if (cleanPrompt) {
    return buildQuotedQuestion(
      "Give me a gentle conceptual hint to think through this activity WITHOUT giving away the answer: ",
      cleanPrompt
    );
  }
  return `Give me a gentle conceptual hint for the ${label} activity without revealing the answer.`;
}

/** Formats a concise summary prompt for a guided section/paragraph checkpoint. */
export function buildCheckpointSummaryPrompt(heading: string, excerpt: string): string {
  return buildQuotedQuestion(
    `Summarize the key takeaway from "${heading}" in 2-3 short bullets: `,
    excerpt
  );
}

/** Formats the automatic explanation prompt for a guided checkpoint. */
export function buildCheckpointExplainPrompt(heading: string, excerpt: string): string {
  return buildQuotedQuestion(
    `We just finished "${heading}". Explain its core idea and anything subtle to notice: `,
    excerpt
  );
}

/** Formats the chapter-end summary prompt covering key takeaways across the full chapter. */
export function buildChapterEndSummaryPrompt(): string {
  return "We just finished this chapter. Summarize the 3-5 most important takeaways and what to remember going forward.";
}

/** Normalizes a checkpoint excerpt so it satisfies teach-back API length constraints consistently. */
export function buildTeachBackExcerpt(heading: string, excerpt: string): string {
  const raw = (excerpt || heading || "").trim();
  if (raw.length >= 10) return raw.slice(0, 2400);
  return `Section: ${raw || "this passage"}`.padEnd(10, ".");
}
