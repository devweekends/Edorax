import type { NativeActivityKind } from "./types";

const LEARN_PANEL_MAP: Record<string, { kind: NativeActivityKind; label: string }> = {
  predict: { kind: "predict", label: "Predict" },
  quiz: { kind: "quiz", label: "Quiz" },
  "check-your-understanding": { kind: "quiz", label: "Check your understanding" },
  "knowledge-check": { kind: "quiz", label: "Knowledge check" },
  "quick-check": { kind: "quiz", label: "Quick check" },
  "open-question": { kind: "open-question", label: "Open question" },
  reflection: { kind: "open-question", label: "Reflection" },
  exercise: { kind: "activity", label: "Exercise" },
  practice: { kind: "activity", label: "Practice" },
  "try-it": { kind: "activity", label: "Try it" },
  "runnable-js": { kind: "activity", label: "Code playground" },
};

const ACTIVITY_HEADING_RE =
  /^(predict|check your understanding|quick check|knowledge check|quiz|try it|your turn|practice question|reflection|open question)\b/i;

const BOILERPLATE_HELPER_RE =
  /^(what happens next\??|choose an outcome|checking\.{0,3}$|select an (answer|option)|pick (one|the reply)|submit(ted)?\.?$|submit (answer|your answer|report)\.?$|save answer\.?$|not quite(\s*\(try \d+\))?[!.]?$|correct[!.]?$|review your prediction|keyboard:|type in the editor|checks?\s*·|add your ai provider key|this short answer is graded|paste it in settings|open ai key settings|answers save automatically|move the slider|tap (each point|the line)|then choose\.?$|say the answer to yourself|press run|this runs only in your browser|nothing is saved|ctrl \+ enter|you can change this code|←|.*→$|link:\s*https?:)/i;

const CARD_BADGE_CHROME_RE =
  /^(predict|knowledge check|check your understanding|quick check|quiz|code lab|ai interview|your turn|open question|checklist|what you learned|optional reading|mandatory reading|javascript|output|your reply|client retry rule|what this picture leaves out|aa|\d+\/\d+|\d+|question \d+ of \d+|card \d+ of \d+|situation \d+ of \d+|showing \d+ of \d+ lines?)$/i;

const FEEDBACK_NOISE_RE = /^(your pick|correct|\+\d+%)$/i;

function isCanvasFigureContainer(el: Element): boolean {
  return (
    el.tagName.toUpperCase() === "FIGURE" &&
    el.hasAttribute("aria-label") &&
    Boolean(el.querySelector('button, input, [role="slider"], [role="radiogroup"]'))
  );
}

/** Detects native interactive learning cards (Predict, Quiz, Open Question, Code, Canvas, Checklist, Reflection) inside chapters. */
export function detectNativeActivityContainer(
  el: Element
): { kind: NativeActivityKind; label: string; completed?: boolean } | null {
  const tag = el.tagName.toUpperCase();
  if (tag === "MAIN" || tag === "ARTICLE" || tag === "BODY" || tag === "HTML") {
    return null;
  }

  const completed = el.getAttribute("data-checkpoint") === "done";

  const panelAttr = (el.getAttribute("data-learn-panel") || "").trim().toLowerCase();
  if (panelAttr && LEARN_PANEL_MAP[panelAttr]) {
    return { ...LEARN_PANEL_MAP[panelAttr], ...(completed ? { completed: true } : {}) };
  }

  if (el.hasAttribute("data-checkpoint")) {
    const hasControlOrHeader = Boolean(
      el.querySelector(
        'header, h2, h3, h4, p, input[type="radio"], input[type="checkbox"], textarea, [role="radiogroup"], button'
      )
    );
    if (hasControlOrHeader) {
      const idText = (el.id || "").toLowerCase();
      if (idText.includes("predict")) {
        return { kind: "predict", label: "Predict", ...(completed ? { completed: true } : {}) };
      }
      if (idText.includes("quiz")) {
        return { kind: "quiz", label: "Quiz", ...(completed ? { completed: true } : {}) };
      }
      if (el.hasAttribute("data-code-exercise") || idText.includes("code")) {
        return { kind: "activity", label: "Code exercise", ...(completed ? { completed: true } : {}) };
      }
      if (idText.includes("interview")) {
        return { kind: "activity", label: "AI interview", ...(completed ? { completed: true } : {}) };
      }
      if (idText.includes("open") || idText.includes("commit")) {
        return { kind: "open-question", label: "Open question", ...(completed ? { completed: true } : {}) };
      }
      if (el.querySelector('[aria-label^="AI interview"]')) {
        return { kind: "activity", label: "AI interview", ...(completed ? { completed: true } : {}) };
      }
      if (el.querySelector('input[type="radio"], input[type="checkbox"], [role="radiogroup"]')) {
        return { kind: "quiz", label: "Quiz", ...(completed ? { completed: true } : {}) };
      }
      if (el.querySelector("textarea")) {
        return { kind: "open-question", label: "Open question", ...(completed ? { completed: true } : {}) };
      }
      return { kind: "activity", label: "Checkpoint activity", ...(completed ? { completed: true } : {}) };
    }
  }

  if (el.hasAttribute("data-checklist")) {
    return { kind: "activity", label: "Checklist" };
  }

  if (el.hasAttribute("data-learning-log")) {
    return { kind: "open-question", label: "Reflection" };
  }

  if (isCanvasFigureContainer(el)) {
    return { kind: "activity", label: "Interactive exercise" };
  }

  if (tag === "SECTION" || tag === "DIV" || tag === "FORM") {
    const hasControl = Boolean(
      el.querySelector('input[type="radio"], input[type="checkbox"], textarea, [role="radiogroup"]')
    );
    if (hasControl) {
      const heading = el.querySelector("h2, h3, h4, p");
      const headingText = (heading?.textContent || "").replace(/\s+/g, " ").trim();
      const match = ACTIVITY_HEADING_RE.exec(headingText);
      if (match) {
        const key = match[1].toLowerCase().replace(/\s+/g, "-");
        if (LEARN_PANEL_MAP[key]) return LEARN_PANEL_MAP[key];
        if (key === "your-turn") return { kind: "activity", label: "Your turn" };
        return { kind: "quiz", label: headingText.slice(0, 40) };
      }
    }
  }

  return null;
}

/** Returns true for any interactive card or reading embed whose internal headings shouldn't act as chapter section splits. */
export function isCardOrActivityContainer(el: Element): boolean {
  return detectNativeActivityContainer(el) !== null || el.hasAttribute("data-must-read");
}

function isReadablePromptCandidate(block: Element, container: Element, label: string): string | null {
  if (
    block.closest(
      '[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"], [role="radiogroup"], [role="listbox"], .sr-only'
    )
  ) {
    return null;
  }

  const text = (block.textContent || "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.toLowerCase() === label.toLowerCase() && container.querySelector("h3, h4")) {
    return null;
  }
  if (CARD_BADGE_CHROME_RE.test(text) || BOILERPLATE_HELPER_RE.test(text)) {
    return null;
  }
  return text;
}

/** Decides whether a block inside an activity card is part of its readable prompt rather than option/chrome UI. */
export function isPromptElementInsideActivity(block: Element, container: Element, label: string): boolean {
  const text = isReadablePromptCandidate(block, container, label);
  if (!text) return false;

  const tag = block.tagName.toUpperCase();

  // Checklist: read only its non-chrome title/heading (avoid "Checklist" / "0/4" badges).
  if (container.hasAttribute("data-checklist")) {
    if (/^H[2-4]$/.test(tag)) return true;
    if (tag === "P") {
      const firstTitle = Array.from(container.querySelectorAll("p, h2, h3, h4")).find((el) =>
        Boolean(isReadablePromptCandidate(el, container, label))
      );
      return firstTitle === block;
    }
    return false;
  }

  // Learning log: read title/instruction and numbered reflection question prompts.
  if (container.hasAttribute("data-learning-log")) {
    if (/^H[2-4]$/.test(tag)) return true;
    if (tag === "P") {
      return text.length >= 12;
    }
    return false;
  }

  // Interactive Canvas figures: read only the main prompt/question/goal (skip limits, legend swatches, counters).
  if (isCanvasFigureContainer(container)) {
    if (tag === "P" || /^H[3-4]$/.test(tag)) {
      const firstPrompt = Array.from(container.querySelectorAll("h3, h4, p")).find((el) => {
        const candidate = isReadablePromptCandidate(el, container, label);
        return Boolean(candidate && candidate.length >= 12);
      });
      return firstPrompt === block;
    }
    return false;
  }

  const header = block.closest("header");
  const isInHeader = Boolean(header && container.contains(header));

  if (/^H[1-6]$/.test(tag)) {
    return true;
  }

  if (isInHeader && tag === "P") {
    return text.length >= 12;
  }

  if (tag === "P") {
    const headerHasTitle = Boolean(container.querySelector("header h2, header h3, header h4"));
    if (!headerHasTitle) {
      const firstBodyPara = Array.from(container.querySelectorAll("p")).find((p) => {
        const candidate = isReadablePromptCandidate(p, container, label);
        return Boolean(candidate && candidate.length >= 12);
      });
      return firstBodyPara === block;
    }
  }

  return false;
}

/** Extracts clean feedback text emitted inside an answered interactive activity card. */
export function extractActivityFeedbackText(container: Element): string {
  const statusEls = Array.from(
    container.querySelectorAll('[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]')
  );
  if (statusEls.length === 0) return "";

  const chunks: string[] = [];
  for (const el of statusEls) {
    const childBlocks =
      typeof el.querySelectorAll === "function"
        ? Array.from(el.querySelectorAll("p, li, div")).filter(
            (child) =>
              typeof child.querySelector !== "function" || child.querySelector("p, li") === null
          )
        : [];
    const rawParts =
      childBlocks.length > 0
        ? childBlocks.map((child) => (child.textContent || "").replace(/\s+/g, " ").trim())
        : (el.textContent || "")
            .split(/\r?\n/)
            .map((line) => line.replace(/\s+/g, " ").trim());
    const cleanParts = rawParts.filter((line) => line && !FEEDBACK_NOISE_RE.test(line));
    const joined = cleanParts.join(" ").replace(/\s+/g, " ").trim();
    if (joined && !chunks.includes(joined)) {
      chunks.push(joined);
    }
  }

  return chunks.join(" ").trim().slice(0, 900);
}
