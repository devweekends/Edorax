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

/** Formats a Tutor prompt to explain the active chapter diagram, flow, or visual canvas. */
export function buildDiagramExplainPrompt(label: string, title?: string, summary?: string): string {
  const cleanTitle = title?.trim() || "";
  const cleanSummary = summary?.trim() || "";
  if (cleanTitle && cleanSummary && cleanSummary !== cleanTitle) {
    return buildQuotedQuestion(
      `Walk me through this ${label.toLowerCase()} ("${cleanTitle}") step by step based on its details: `,
      cleanSummary
    );
  }
  if (cleanTitle) {
    return `Walk me through the "${cleanTitle}" ${label.toLowerCase()} in plain words: what each part does and what happens if one part fails.`;
  }
  return `Explain what this ${label.toLowerCase()} shows step by step and what key idea to take away from it.`;
}

/** Formats a Tutor prompt to explain the active code snippet, diff, terminal command, or API request. */
export function buildCodeExplainPrompt(label: string, title?: string, snippet?: string): string {
  const cleanTitle = title?.trim() || "";
  const cleanSnippet = snippet?.trim() || "";
  if (cleanSnippet) {
    const prefix = cleanTitle
      ? `Walk me through this ${label.toLowerCase()} ("${cleanTitle}") line by line and explain why it works: `
      : `Walk me through this ${label.toLowerCase()} line by line and explain why it works: `;
    return buildQuotedQuestion(prefix, cleanSnippet);
  }
  if (cleanTitle) {
    return `Walk me through the "${cleanTitle}" ${label.toLowerCase()} line by line and explain what it demonstrates.`;
  }
  return `Explain this ${label.toLowerCase()} example clearly and highlight what to pay attention to.`;
}

/** Formats the chapter-end summary prompt covering key takeaways across the full chapter. */
export function buildChapterEndSummaryPrompt(hasChapterRecap = false): string {
  if (hasChapterRecap) {
    return "This chapter already has a recap list. Highlight the 2-3 trickiest pitfalls, how the ideas connect in practice, and what to try next.";
  }
  return "We just finished this chapter. Summarize the 3-5 most important takeaways and what to remember going forward.";
}

/** Normalizes a checkpoint excerpt so it satisfies teach-back API length constraints consistently. */
export function buildTeachBackExcerpt(heading: string, excerpt: string): string {
  const raw = (excerpt || heading || "").trim();
  if (raw.length >= 10) return raw.slice(0, 2400);
  return `Section: ${raw || "this passage"}`.padEnd(10, ".");
}
