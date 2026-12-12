import type {
  ChapterTeachBackEvaluation,
  PracticeQuizCheckItemResult,
  PracticeQuizQuestion,
} from "@/shared/api/chapters";

const OPTION_LETTERS = ["Option A", "Option B", "Option C", "Option D", "Option E", "Option F"];

/** Strips Markdown syntax and code fences into natural spoken text. */
export function cleanSpeechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, "Code example omitted.")
    .replace(/[*_`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Formats a natural teacher script reading a Practice Quiz question and its choices. */
export function buildPracticeQuizQuestionSpeech(
  question: PracticeQuizQuestion,
  index: number,
  total: number,
  includeIntro: boolean,
  focus?: string
): string {
  const parts: string[] = [];
  if (includeIntro) {
    const cleanFocus = focus ? cleanSpeechText(focus) : "";
    parts.push(
      cleanFocus ? `Here is a quick check on ${cleanFocus}.` : "Here is a quick check on what we just read."
    );
  }
  const cleanPrompt = cleanSpeechText(question.prompt);
  if (total > 1) {
    parts.push(`Question ${index + 1} of ${total}: ${cleanPrompt}`);
  } else {
    parts.push(cleanPrompt);
  }
  if (question.quizType === "multiple" && !/select all that apply/i.test(cleanPrompt)) {
    parts.push("Select all that apply.");
  }
  question.options.forEach((opt, i) => {
    const label = OPTION_LETTERS[i] ?? `Option ${i + 1}`;
    const cleanOpt = cleanSpeechText(opt.label);
    if (cleanOpt) {
      const suffix = /[.!?]$/.test(cleanOpt) ? "" : ".";
      parts.push(`${label}: ${cleanOpt}${suffix}`);
    }
  });
  return parts.join(" ");
}

/** Formats teacher spoken feedback for a graded Practice Quiz question. */
export function buildPracticeQuizFeedbackSpeech(
  question: PracticeQuizQuestion,
  result: PracticeQuizCheckItemResult
): string {
  const parts: string[] = [result.isCorrect ? "Nice job, that's right." : "Not quite."];
  if (!result.isCorrect) {
    const correctSet = new Set(result.correctOptionIds);
    const rightLabels = question.options
      .map((opt, idx) =>
        correctSet.has(opt.id) ? `${OPTION_LETTERS[idx] ?? `Option ${idx + 1}`}: ${cleanSpeechText(opt.label)}` : ""
      )
      .filter(Boolean);
    if (rightLabels.length === 1) {
      parts.push(`The best answer is ${rightLabels[0]}.`);
    } else if (rightLabels.length > 1) {
      parts.push(`The correct answers are ${rightLabels.join("; ")}.`);
    }
  }
  const cleanExp = cleanSpeechText(result.explanation);
  if (cleanExp) {
    parts.push(cleanExp);
  }
  return parts.join(" ");
}

/** Formats spoken feedback immediately after submitting a Practice Quiz set. */
export function buildPracticeQuizSummarySpeech(
  score: number,
  maxScore: number,
  questions: ReadonlyArray<PracticeQuizQuestion>,
  results: ReadonlyArray<PracticeQuizCheckItemResult>
): string {
  if (maxScore === 1 && questions[0] && results[0]) {
    return buildPracticeQuizFeedbackSpeech(questions[0], results[0]);
  }
  const tail =
    score === maxScore
      ? "Every answer was right."
      : "Click Listen on any question to hear its explanation.";
  return `You scored ${score} out of ${maxScore}. ${tail}`;
}

/** Spoken cue when Guided Mode pauses on "Pause and wait for my question" or at chapter end. */
export function buildCheckpointPauseSpeech(topic?: string, isChapterEnd = false): string {
  if (isChapterEnd) {
    return "You finished this chapter. Ready for a quick wrap-up quiz, summary, or question?";
  }
  const cleanTopic = topic ? cleanSpeechText(topic) : "";
  if (cleanTopic) {
    return `We just finished ${cleanTopic}. Ready for a quick quiz, explanation, or voice teach-back?`;
  }
  return "We reached a reading checkpoint. Ready for a quick quiz, explanation, or voice teach-back?";
}

/** Spoken cue when Read-Aloud pauses automatically for an on-page interactive card. */
export function buildActivityPauseSpeech(label: string): string {
  const cleanLabel = cleanSpeechText(label) || "activity";
  const article = /^[aeiou]|^ai\b/i.test(cleanLabel) ? "an" : "a";
  return `There is ${article} ${cleanLabel} check on the page. Try answering it right there, or click Hint for a clue.`;
}

/** Spoken verdict and key takeaway after evaluating a 1-shot Voice Teach-Back explanation. */
export function buildTeachBackFeedbackSpeech(evaluation: ChapterTeachBackEvaluation): string {
  const intro =
    evaluation.verdict === "strong"
      ? "Strong explanation."
      : evaluation.verdict === "partial"
        ? "Good start, almost there."
        : "Let's review this quickly.";
  const parts = [intro, cleanSpeechText(evaluation.feedback)];
  if (evaluation.missedPoint) {
    parts.push(`Key detail to add: ${cleanSpeechText(evaluation.missedPoint)}`);
  }
  return parts.filter(Boolean).join(" ");
}
