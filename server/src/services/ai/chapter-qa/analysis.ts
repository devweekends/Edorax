import { createHash } from "node:crypto";
import type { QuestionCategory, QuestionSignal } from "../../../shared/api/ai-quality.js";

// Deterministic, explainable helpers for the AI answer quality analytics
// (docs/18-ai-answer-quality.mdx). Nothing here calls a model or the database. The labels are
// heuristics: they group questions for the admin dashboard and are never shown to learners as facts.

/** Lowercase, Unicode-normalised, punctuation removed, whitespace collapsed. Works for any script. */
export function normalizeQuestion(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** sha256 of the normalised question, so the same question groups without comparing text. Null for an empty question. */
export function questionHash(text: string): string | null {
  const normalised = normalizeQuestion(text);
  return normalised ? createHash("sha256").update(normalised).digest("hex") : null;
}

// ---- Categories ------------------------------------------------------------------------------------------------

const TROUBLESHOOTING =
  /\b(error|errors|exception|traceback|stack ?trace|bug|bugs|debug|crash(es|ed|ing)?|fail(s|ed|ing|ure)?|broken|not working|doesn'?t work|does not work|won'?t (run|work|start|compile|load)|can'?t (run|install|connect|start)|cannot (run|install|connect|start)|timeout|permission denied|not found|fix)\b/;
const CODING =
  /```|`[^`\n]+`|\b(code|snippet|function|functions|method|variable|variables|syntax|loop|loops|array|arrays|regex|compile|compiler|python|javascript|typescript|java|golang|rust|sql|html|css|react|node\.?js|json|query|script|programming|algorithm|implement|library)\b|c\+\+|c#/;
const TECHNICAL =
  /\b(server|servers|database|databases|api|apis|endpoint|http|https|docker|container|kubernetes|git|github|deploy|deployment|install|installation|config|configuration|environment|linux|terminal|command|cli|network|dns|ssl|tls|cache|cloud|aws|azure|gcp|framework|architecture|performance|latency|security|authentication|authorization)\b/;
const COURSE =
  /\b(chapter|lesson|section|course|quiz|exercise|assignment|checkpoint|prerequisite|summary|summarize|recap|main idea|takeaway|takeaways|this (part|topic|page))\b/;
const CONCEPT =
  /^(what('s| is| are| does)|explain|define|difference between|how (does|do|is)|why (is|does|do|are)|meaning of|tell me about|describe|can you explain|eli5)\b|\b(difference between|in simple terms|meaning of)\b/;

/** Phones type ’ for the apostrophe; the patterns below use '. */
const straightenQuotes = (text: string) => text.replace(/[\u2018\u2019]/g, "'");

/**
 * One primary topic per question. The first matching rule wins, in this order: troubleshooting,
 * code, technical, course logistics, concept explanation, then general. Questions in any
 * language that match no keyword fall into GENERAL.
 */
export function categorizeQuestion(text: string): QuestionCategory {
  const lower = straightenQuotes(text.toLowerCase());
  if (TROUBLESHOOTING.test(lower)) return "TROUBLESHOOTING";
  if (CODING.test(lower)) return "CODING";
  if (TECHNICAL.test(lower)) return "TECHNICAL";
  if (COURSE.test(lower)) return "COURSE";
  if (CONCEPT.test(lower.trim())) return "CONCEPT";
  return "GENERAL";
}

// ---- Learner signals ----------------------------------------------------------------------------------------

const SIMPLIFY =
  /\b(simpler|simplify|simply|eli5|explain (it )?like|in (plain|simple) (english|words|terms)|too (complex|complicated|technical|advanced|hard)|dumb (it )?down|easier (way|to understand)|layman|for a beginner)\b/;
const CORRECTION =
  /\b(that('s| is) (wrong|incorrect|not (right|correct|true))|you('re| are) wrong|(is|was|are) (wrong|incorrect)|incorrect|that('s| is) not what i (asked|meant)|didn'?t (answer|help)|doesn'?t (answer|help)|not helpful|mistake)\b/;
const CLARIFICATION =
  /\b(i don'?t (understand|get)|confus(ed|ing)|what do you mean|can you (clarify|rephrase|elaborate)|clarify|elaborate|unclear|still (don'?t|do not|not)|(explain|say) (that |it )?again|more (detail|details|examples?))\b/;

export function detectSignals(text: string): QuestionSignal[] {
  const lower = straightenQuotes(text.toLowerCase());
  const signals: QuestionSignal[] = [];
  if (SIMPLIFY.test(lower)) signals.push("SIMPLIFY_REQUEST");
  if (CORRECTION.test(lower)) signals.push("CORRECTION");
  if (CLARIFICATION.test(lower)) signals.push("CLARIFICATION");
  return signals;
}

// ---- Declines -----------------------------------------------------------------------------------------------------

/** The prompt tells the model to decline off-topic questions in one friendly sentence mentioning the chapter. */
export function looksLikeDecline(answer: string): boolean {
  const words = answer.trim().split(/\s+/).length;
  return words <= 45 && /\b(this chapter|the chapter)\b/i.test(answer) && /\b(only|cannot|can't|can not|unable|not able)\b/i.test(answer);
}

// ---- Heuristic answer checks ----------------------------------------------------------------------------

export type RuleEvaluation = {
  /** 1 to 5, or null when the check could not be made. */
  relevance: number | null;
  completeness: number | null;
  clarity: number | null;
  flags: string[];
  /** One plain sentence per dimension saying exactly what was measured. */
  rationale: Record<string, string>;
};

const STOPWORDS = new Set(
  "about above after again also because been before being between both could does doing during each from have having here into just like make more most much only other over please same should some such than that their them then there these they this those through under until very want what when where which while will with would your explain tell give show need help understand".split(" ")
);

function stem(word: string): string {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 5 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 4 && /(ss|us|is)$/.test(word)) return word; // class, status, analysis
  if (word.length > 4 && /(ches|shes|sses|xes|zes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith("s")) return word.slice(0, -1);
  return word;
}

function contentWords(text: string): Set<string> {
  return new Set(
    normalizeQuestion(text)
      .split(" ")
      .filter((word) => word.length >= 4 && !STOPWORDS.has(word))
      .map(stem)
  );
}

const CLEAN_ENDING = /[.!?…)\]"'`*:;。！？]$/;

function overlapScore(overlap: number): number {
  if (overlap >= 0.6) return 5;
  if (overlap >= 0.4) return 4;
  if (overlap >= 0.25) return 3;
  if (overlap >= 0.1) return 2;
  return 1;
}

/**
 * Cheap structural checks on one answer. They find problems; they cannot confirm quality.
 * Relevance is the share of the question's distinctive words that also appear in the answer.
 * Completeness only looks for a cut-off, unclosed code block or very short answer (4 means
 * "no structural problem found", not "verified complete"). Clarity looks at sentence length.
 * Accuracy is never produced here.
 */
export function evaluateByRules(input: { question: string; answer: string; declined: boolean }): RuleEvaluation {
  const answer = input.answer.trim();
  const flags: string[] = [];
  const rationale: Record<string, string> = {};

  if (input.declined) {
    flags.push("DECLINED");
    const note = "The assistant declined this question, so the heuristic scores are not computed.";
    return { relevance: null, completeness: null, clarity: null, flags, rationale: { relevance: note, completeness: note, clarity: note } };
  }

  // Relevance: word overlap with the question.
  let relevance: number | null = null;
  const questionWords = contentWords(input.question);
  if (questionWords.size < 2) {
    rationale.relevance = "The question has too few distinctive words for an overlap check.";
  } else {
    const answerWords = contentWords(answer);
    let shared = 0;
    for (const word of questionWords) if (answerWords.has(word)) shared += 1;
    const overlap = shared / questionWords.size;
    relevance = overlapScore(overlap);
    if (overlap < 0.15) flags.push("LOW_OVERLAP");
    rationale.relevance = `${shared} of ${questionWords.size} distinctive question words appear in the answer (${Math.round(overlap * 100)}%). This is word overlap, not understanding.`;
  }

  // Completeness: structural problems only.
  const words = answer ? answer.split(/\s+/).length : 0;
  const fences = (answer.match(/```/g) ?? []).length;
  const truncated = answer.length > 0 && !CLEAN_ENDING.test(answer);
  const unbalanced = fences % 2 === 1;
  const tooShort = words < 12;
  if (truncated) flags.push("TRUNCATED");
  if (unbalanced) flags.push("UNBALANCED_CODE_FENCE");
  if (tooShort) flags.push("TOO_SHORT");
  const completeness = truncated || unbalanced || tooShort ? 2 : 4;
  rationale.completeness =
    completeness === 2
      ? [truncated ? "the answer does not end like a finished sentence" : null, unbalanced ? "a code block is not closed" : null, tooShort ? `it is only ${words} words` : null]
          .filter(Boolean)
          .join("; ") + "."
      : "No structural problem found: it ends cleanly, closes code blocks and is not very short. This does not check that every part of the question was answered.";

  // Clarity: sentence length, and the "no headings" rule from the prompt.
  const prose = answer.replace(/```[\s\S]*?```/g, " ");
  const sentences = prose.split(/(?<=[.!?。！？])\s+/).filter((sentence) => sentence.trim().length > 0);
  const averageWords = sentences.length > 0 ? sentences.reduce((sum, sentence) => sum + sentence.trim().split(/\s+/).length, 0) / sentences.length : 0;
  if (/^#{1,6}\s/m.test(answer)) flags.push("USES_HEADINGS");
  let clarity = 4;
  if (averageWords > 30) {
    clarity = 2;
    flags.push("LONG_SENTENCES");
  } else if (averageWords > 22) {
    clarity = 3;
  }
  rationale.clarity = `Sentences average ${averageWords.toFixed(1)} words. Long sentences are harder to read; this does not judge the explanation itself.`;

  return { relevance, completeness, clarity, flags, rationale };
}
