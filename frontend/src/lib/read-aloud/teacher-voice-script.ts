import type {
  ChapterTeachBackEvaluation,
  PracticeQuizCheckItemResult,
  PracticeQuizQuestion,
} from "@/shared/api/chapters";
import type { NativeActivityKind } from "./types";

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

/** Formats spoken quiz choices ("Option A: ...") appended after reading a quiz prompt. */
export function formatQuizChoicesSpeech(choices: ReadonlyArray<string>): string {
  const parts = choices
    .map((choice, idx) => {
      const clean = cleanSpeechText(choice);
      if (!clean) return "";
      const label = OPTION_LETTERS[idx] ?? `Option ${idx + 1}`;
      const suffix = /[.!?]$/.test(clean) ? "" : ".";
      return `${label}: ${clean}${suffix}`;
    })
    .filter(Boolean);
  return parts.join(" ");
}

function pickVariant(variants: ReadonlyArray<string>, variantIndex = 0): string {
  const safeIndex = Number.isFinite(variantIndex) ? Math.abs(Math.trunc(variantIndex)) : 0;
  return variants[safeIndex % variants.length] ?? variants[0] ?? "";
}

/** Spoken intro cue immediately before reading an inline chapter activity or quiz aloud. */
export function buildActivityIntroSpeech(
  label: string,
  kind: NativeActivityKind,
  variantIndex = 0
): string {
  if (kind === "diagram" || kind === "code") return "";
  if (kind === "quiz") {
    return pickVariant(
      [
        "Here is a quick quiz.",
        "Let's check that with a quick quiz.",
        "Time for a quick quiz.",
      ],
      variantIndex
    );
  }
  if (kind === "predict") {
    return pickVariant(
      [
        "Here is a quick prediction.",
        "Pause and predict what happens next.",
        "Let's make a quick prediction.",
      ],
      variantIndex
    );
  }
  if (kind === "open-question") {
    return pickVariant(
      [
        "Here is a quick reflection question.",
        "Here is an open question to think through.",
        "Take a moment with this question.",
      ],
      variantIndex
    );
  }
  const cleanLabel = cleanSpeechText(label);
  if (/code exercise/i.test(cleanLabel)) {
    return pickVariant(
      [
        "Here is a quick coding exercise.",
        "Let's practice with this code exercise.",
        "Time for a hands-on code check.",
      ],
      variantIndex
    );
  }
  if (/ai interview/i.test(cleanLabel)) {
    return pickVariant(
      [
        "Here is a quick AI interview check.",
        "Let's try this interview prompt.",
      ],
      variantIndex
    );
  }
  if (/capstone/i.test(cleanLabel)) {
    return pickVariant(
      [
        "Here is a capstone check.",
        "Let's test this with a capstone exercise.",
      ],
      variantIndex
    );
  }
  if (/lab/i.test(cleanLabel)) {
    return pickVariant(
      [
        "Here is a hands-on lab.",
        "Let's try this hands-on lab check.",
      ],
      variantIndex
    );
  }
  return pickVariant(
    [
      "Here is a quick interactive exercise.",
      "Let's try this interactive check.",
      "Time for a quick hands-on check.",
    ],
    variantIndex
  );
}

/** Spoken cue when Read-Aloud pauses for a diagram, code block, or interactive card. */
export function buildActivityPauseSpeech(
  label: string,
  kind?: NativeActivityKind,
  title?: string,
  variantIndex = 0
): string {
  const cleanLabel = cleanSpeechText(label) || "activity";
  const cleanTitle = title ? cleanSpeechText(title) : "";
  if (kind === "diagram") {
    if (cleanTitle) {
      if (/\bdiagram\b/i.test(cleanTitle)) {
        return pickVariant(
          [
            `Here is the ${cleanTitle}. Take a look at the visual, click Explain for a guided walkthrough, or click Continue.`,
            `Let's pause on the ${cleanTitle}. Inspect it above, or tap Explain to break it down.`,
            `Take a moment with the ${cleanTitle}. Review the visual above, or click Explain to walk through it.`,
          ],
          variantIndex
        );
      }
      return pickVariant(
        [
          `Here is a diagram of ${cleanTitle}. Take a look at the visual, click Explain for a guided walkthrough, or click Continue.`,
          `Here is the ${cleanTitle} diagram. Inspect the visual above, or tap Explain for a walkthrough.`,
          `Take a moment to look at ${cleanTitle}. Click Explain to walk through the diagram, or click Continue.`,
        ],
        variantIndex
      );
    }
    return pickVariant(
      [
        "Here is a diagram. Take a look at the visual, click Explain for a walkthrough, or click Continue.",
        "Here is a visual walkthrough. Inspect it above, or tap Explain to break it down.",
        `Pause here to look over this ${cleanLabel.toLowerCase()}. Click Explain for a walkthrough, or click Continue.`,
      ],
      variantIndex
    );
  }
  if (kind === "code") {
    if (cleanTitle) {
      return pickVariant(
        [
          `Here is a code example for ${cleanTitle}. Review it above, click Explain for a walkthrough, or click Continue.`,
          `Here is the ${cleanTitle} snippet. Look it over, or tap Explain for a line-by-line walkthrough.`,
          `Take a moment to inspect ${cleanTitle}. Click Explain to walk through the code, or click Continue.`,
        ],
        variantIndex
      );
    }
    return pickVariant(
      [
        "Here is a code example. Review it above, click Explain for a walkthrough, or click Continue.",
        "Here is a quick code snippet to inspect. Tap Explain for a walkthrough, or click Continue.",
        `Pause here to review the ${cleanLabel.toLowerCase()}. Click Explain for a walkthrough, or click Continue.`,
      ],
      variantIndex
    );
  }
  return pickVariant(
    [
      `Try the ${cleanLabel} check on the page, or click Hint for a clue.`,
      `Give this ${cleanLabel.toLowerCase()} check a try above, or tap Hint if you want a nudge.`,
      `Take a moment to try the ${cleanLabel.toLowerCase()} check above, then click Continue when you're ready.`,
    ],
    variantIndex
  );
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
