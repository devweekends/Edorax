import {
  detectCodeBlockContainer,
  detectNativeActivityContainer,
  extractBlockSummaryText,
  extractQuizOptionLabels,
  isCardOrActivityContainer,
  isPromptElementInsideActivity,
} from "./page-activity";
import { segmentSentences, segmentWords } from "./segmentation";
import { formatQuizChoicesSpeech } from "./teacher-voice-script";
import type {
  CodeBlockMode,
  ExtractedSentence,
  NativeActivityAnchor,
  NativeActivityKind,
  TextSegment,
} from "./types";

export interface ExtractOptions {
  skipCodeBlocks?: boolean;
  codeBlockMode?: CodeBlockMode;
  pauseOnDiagrams?: boolean;
  readInlineQuizChoices?: boolean;
  readGoDeeper?: boolean;
}

// "code-block-lang" is the language badge on code blocks: announced once by codeIntroSpeech instead.
const SKIP_CLASS_NAMES = new Set(["xterm", "react-flow", "monaco-editor", "cm-editor", "code-block-lang"]);

/**
 * Turns one line of code into words a voice can say: operators become words, `a.b` becomes
 * "a dot b", template slots keep their contents, and brackets, quotes and semicolons are dropped.
 */
export function codeLineToSpeech(line: string): string {
  return line
    .replace(/\$\{([^}]*)\}/g, " $1 ")
    .replace(/!==?/g, " not equal to ")
    .replace(/===?/g, " equals ")
    .replace(/=>/g, " gives ")
    .replace(/&&/g, " and ")
    .replace(/\|\|/g, " or ")
    .replace(/<=/g, " at most ")
    .replace(/>=/g, " at least ")
    .replace(/\+\+/g, " plus one ")
    .replace(/(^|\s)\.\//g, "$1")
    .replace(/(?<![<>!=+\-*/])=(?!=)/g, " is ")
    .replace(/(\w)\.(?=\w)/g, "$1 dot ")
    .replace(/[{}[\]();,`"'<>:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** What to say before the first line of a code block, from its language badge (e.g. "JavaScript"). */
export function codeIntroSpeech(languageLabel: string | null | undefined): string {
  const raw = (languageLabel ?? "").trim();
  if (!raw || /^(text|plaintext)$/i.test(raw)) return "Here's the code.";
  // Unknown languages are shown upper-cased ("DOCKERFILE"); say long ones as a word.
  const name = raw.length > 4 && raw === raw.toUpperCase() ? raw.charAt(0) + raw.slice(1).toLowerCase() : raw;
  return `Here's the ${name} code.`;
}

const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "SVG",
  "CANVAS",
  "VIDEO",
  "AUDIO",
  "IFRAME",
  "NAV",
  "FOOTER",
  "ASIDE",
  "BUTTON",
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "OPTION",
  "LABEL",
  "FORM",
  "TEMPLATE",
]);

const BLOCK_TAGS = new Set([
  "P",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "BLOCKQUOTE",
  "PRE",
  "DT",
  "DD",
  "FIGCAPTION",
  "TD",
  "TH",
  "ARTICLE",
  "SECTION",
  "DIV",
]);

const BLOCK_DISPLAY_VALUES = new Set(["block", "flex", "grid", "list-item", "table-cell", "table-caption"]);

function effectiveCodeMode(options: ExtractOptions): CodeBlockMode {
  if (options.codeBlockMode) return options.codeBlockMode;
  return options.skipCodeBlocks ? "skip" : "read";
}

function isBlockElement(el: Element): boolean {
  if (BLOCK_TAGS.has(el.tagName.toUpperCase())) return true;
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const display = window.getComputedStyle(el).display;
    return BLOCK_DISPLAY_VALUES.has(display);
  }
  return false;
}

function isInsideClosedDetails(el: Element, root: Element, readGoDeeper: boolean): boolean {
  let curr: Element | null = el;
  let passedSummary = false;
  while (curr && curr !== root) {
    const tag = curr.tagName.toUpperCase();
    if (tag === "SUMMARY") {
      passedSummary = true;
    } else if (tag === "DETAILS") {
      const isOpen = curr.hasAttribute("open");
      if (!isOpen) {
        if (curr.hasAttribute("data-go-deeper")) {
          if (!readGoDeeper) return true;
          // Reading "Go deeper" is on: its body is read too, and the player opens the fold when it
          // gets there. Keep checking outer folds.
          passedSummary = false;
          curr = curr.parentElement;
          continue;
        }
        return !passedSummary;
      }
      passedSummary = false;
    }
    curr = curr.parentElement;
  }
  return false;
}

function isElementVisible(el: Element, root: Element, options: ExtractOptions = {}): boolean {
  if (el.hasAttribute("data-hl-toolbar") || el.hasAttribute("data-hl-card")) return false;
  if (el.getAttribute("data-read-aloud-skip") === "true") return false;
  if (el.getAttribute("role") === "tooltip") return false;
  if (el.classList?.contains("sr-only")) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (el.hasAttribute("hidden")) return false;
  for (const cls of SKIP_CLASS_NAMES) {
    if (el.classList?.contains(cls)) return false;
  }

  const tag = el.tagName.toUpperCase();
  const isInlineButton = tag === "BUTTON" && el.hasAttribute("data-read-aloud-inline");
  const isCalloutAside =
    tag === "ASIDE" && (el.hasAttribute("data-read-aloud-callout") || el.getAttribute("role") === "note");
  if (SKIP_TAGS.has(tag) && !isInlineButton && !isCalloutAside) return false;

  if (tag === "SECTION" || tag === "DIV") {
    const ariaLabel = (el.getAttribute("aria-label") || "").trim().toLowerCase();
    if (
      ariaLabel === "listen to this chapter" ||
      ariaLabel === "audio player" ||
      el.querySelector(":scope > audio[data-narration]") !== null
    ) {
      return false;
    }
  }

  if (isInsideClosedDetails(el, root, Boolean(options.readGoDeeper))) {
    return false;
  }

  const codeMode = effectiveCodeMode(options);
  if (codeMode === "skip") {
    if (
      tag === "PRE" ||
      tag === "CODE" && el.parentElement?.tagName.toUpperCase() === "PRE" ||
      el.classList?.contains("shiki-figure") ||
      el.hasAttribute("data-rehype-pretty-code-figure") ||
      el.hasAttribute("data-rehype-pretty-code-fragment") ||
      el.hasAttribute("data-api-request-panel") ||
      ["diff", "terminal", "repo", "html-preview"].includes((el.getAttribute("data-learn-panel") || "").toLowerCase())
    ) {
      return false;
    }
  } else if (codeMode === "pause") {
    const inHeader = typeof el.closest === "function" && Boolean(el.closest("header"));
    if (!inHeader && detectCodeBlockContainer(el) !== null) {
      return false;
    }
    if (
      !inHeader &&
      (tag === "PRE" || tag === "TABLE") &&
      typeof el.closest === "function" &&
      Boolean(
        el.closest(
          '[data-api-request-panel], [data-learn-panel="diff"], [data-learn-panel="terminal"], [data-learn-panel="repo"], [data-learn-panel="html-preview"]'
        )
      )
    ) {
      return false;
    }
  }

  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
  }
  return true;
}

function getNearestBlockAncestor(node: Node, root: Element): Element {
  let curr: Node | null = node.parentElement;
  while (curr && curr !== root) {
    if (typeof Element !== "undefined" && curr instanceof Element && isBlockElement(curr)) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return root;
}

function findCardOrActivityAncestor(block: Element, root: Element): Element | null {
  let curr: Element | null = block;
  while (curr && curr !== root) {
    if (isCardOrActivityContainer(curr)) return curr;
    curr = curr.parentElement;
  }
  return null;
}

function detectHeadingMeta(
  block: Element,
  root: Element
): { blockTag: string; isHeading: boolean; headingLevel?: number } {
  const directTag = block.tagName.toUpperCase();
  if (findCardOrActivityAncestor(block, root) !== null) {
    return { blockTag: directTag, isHeading: false };
  }

  const directMatch = directTag.match(/^H([1-6])$/);
  if (directMatch) {
    return { blockTag: directTag, isHeading: true, headingLevel: Number(directMatch[1]) };
  }

  let curr: Element | null = block.parentElement;
  let depth = 0;
  while (curr && curr !== root && depth < 4) {
    const tag = curr.tagName.toUpperCase();
    const match = tag.match(/^H([1-6])$/);
    if (match) {
      return { blockTag: tag, isHeading: true, headingLevel: Number(match[1]) };
    }
    curr = curr.parentElement;
    depth++;
  }

  return { blockTag: directTag, isHeading: false };
}

function collectBlockGroups(
  doc: Document,
  root: Element,
  options: ExtractOptions = {}
): Array<{ block: Element; nodes: Text[] }> {
  const groups: Array<{ block: Element; nodes: Text[] }> = [];
  let lastBlock: Element | null = null;
  let currentNodes: Text[] = [];

  const SHOW_TEXT = typeof NodeFilter !== "undefined" ? NodeFilter.SHOW_TEXT : 4;
  const FILTER_ACCEPT = typeof NodeFilter !== "undefined" ? NodeFilter.FILTER_ACCEPT : 1;
  const FILTER_REJECT = typeof NodeFilter !== "undefined" ? NodeFilter.FILTER_REJECT : 2;

  const walker = doc.createTreeWalker(root, SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) {
        if (node.nodeValue && /\s/.test(node.nodeValue) && node.parentElement) {
          let curr: Element | null = node.parentElement;
          while (curr && curr !== root) {
            if (!isElementVisible(curr, root, options)) return FILTER_REJECT;
            curr = curr.parentElement;
          }
          return FILTER_ACCEPT;
        }
        return FILTER_REJECT;
      }

      let curr: Element | null = node.parentElement;
      while (curr && curr !== root) {
        if (!isElementVisible(curr, root, options)) return FILTER_REJECT;
        curr = curr.parentElement;
      }
      return FILTER_ACCEPT;
    },
  });

  let currentNode: Node | null;
  while ((currentNode = walker.nextNode())) {
    const textNode = currentNode as Text;
    const block = getNearestBlockAncestor(textNode, root);
    if (!textNode.nodeValue?.trim() && block !== lastBlock) {
      continue;
    }
    if (block !== lastBlock || currentNodes.length === 0) {
      currentNodes = [textNode];
      groups.push({ block, nodes: currentNodes });
      lastBlock = block;
    } else {
      currentNodes.push(textNode);
    }
  }

  return groups;
}

function buildSegmentsFromNodes(nodes: Text[]): {
  fullText: string;
  segments: TextSegment[];
} {
  let fullText = "";
  const segments: TextSegment[] = [];

  for (const node of nodes) {
    const val = node.nodeValue ?? "";
    if (!val) continue;
    const clean = val.replace(/[\r\n\t]/g, " ");
    const start = fullText.length;
    fullText += clean;
    segments.push({ node, start, end: fullText.length });
  }

  return { fullText, segments };
}

function findNativeActivityAncestor(
  block: Element,
  root: Element
): { containerEl: Element; kind: NativeActivityKind; label: string; completed?: boolean } | null {
  let curr: Element | null = block;
  let match: { containerEl: Element; kind: NativeActivityKind; label: string; completed?: boolean } | null = null;
  while (curr && curr !== root) {
    const detected = detectNativeActivityContainer(curr);
    if (detected) {
      match = { containerEl: curr, ...detected };
    }
    curr = curr.parentElement;
  }
  return match;
}

function normalizeWithOffsetMap(raw: string): { normalized: string; toRawOffset: number[] } {
  let normalized = "";
  const toRawOffset: number[] = [];
  let prevWasSpace = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === " ") {
      if (normalized.length === 0 || prevWasSpace) continue;
      prevWasSpace = true;
      normalized += " ";
      toRawOffset.push(i);
    } else {
      prevWasSpace = false;
      normalized += ch;
      toRawOffset.push(i);
    }
  }

  if (normalized.endsWith(" ")) {
    normalized = normalized.slice(0, -1);
    toRawOffset.pop();
  }

  return { normalized, toRawOffset };
}

const GENERIC_VISUAL_TITLES = new Set(["diagram", "walkthrough", "interactive visual", "visual", "figure"]);

/**
 * True when a diagram's visible title adds nothing when spoken: it repeats the section heading the
 * learner just heard, or it is only a generic label such as "Walkthrough".
 */
export function isRedundantVisualTitle(text: string, sectionHeading: string, label: string): boolean {
  const norm = (value: string) => value.trim().toLowerCase().replace(/[.:]+$/, "").replace(/\s+/g, " ");
  const title = norm(text);
  if (!title) return false;
  if (GENERIC_VISUAL_TITLES.has(title) || title === norm(label)) return true;
  return Boolean(sectionHeading) && title === norm(sectionHeading);
}

function collectStandaloneVisualAndCodeContainers(
  article: HTMLElement,
  options: ExtractOptions,
  alreadyAttached: Set<Element>
): Array<{ el: Element; kind: "diagram" | "code"; label: string }> {
  const codeMode = effectiveCodeMode(options);
  const wantDiagrams = options.pauseOnDiagrams !== false;
  const wantCode = codeMode === "pause";
  if (!wantDiagrams && !wantCode) return [];
  if (typeof article.querySelectorAll !== "function") return [];

  const candidates = Array.from(
    article.querySelectorAll(
      '[data-read-aloud-kind="diagram"], [data-visual-walkthrough], .diagram-scroll-container, [data-learn-panel], [data-api-request-panel], .shiki-figure, [data-rehype-pretty-code-figure], [data-rehype-pretty-code-fragment], pre'
    )
  );

  const selected: Array<{ el: Element; kind: "diagram" | "code"; label: string }> = [];
  for (const el of candidates) {
    if (alreadyAttached.has(el)) continue;
    // A diagram attached to its title sentence still has inner containers (one per colour theme);
    // they belong to that diagram, not to new ones.
    if (Array.from(alreadyAttached).some((attached) => attached.contains(el))) continue;
    if (selected.some((existing) => existing.el.contains(el))) continue;
    if (
      typeof el.closest === "function" &&
      (el.closest('[data-read-aloud-skip="true"], [hidden], [aria-hidden="true"]') ||
        isInsideClosedDetails(el, article, Boolean(options.readGoDeeper)))
    ) {
      continue;
    }

    const detected = detectNativeActivityContainer(el);
    if (!detected) continue;
    if (detected.kind !== "diagram" && detected.kind !== "code") continue;
    if (detected.kind === "diagram" && !wantDiagrams) continue;
    if (detected.kind === "code" && !wantCode) continue;

    // Skip code blocks embedded inside exercises or diagrams.
    if (
      detected.kind === "code" &&
      typeof el.closest === "function" &&
      el.closest(
        '[data-read-aloud-kind="quiz"], [data-read-aloud-kind="open-question"], [data-read-aloud-kind="predict"], [data-read-aloud-kind="diagram"], [data-code-exercise]'
      )
    ) {
      continue;
    }

    selected.push({ el, kind: detected.kind, label: detected.label });
  }

  return selected;
}

/** Extracts ordered readable sentences and DOM text-node segments from a chapter article element. */
export function extractArticleSentences(
  article: HTMLElement,
  options: ExtractOptions = {}
): ExtractedSentence[] {
  const doc = article.ownerDocument;
  const groups = collectBlockGroups(doc, article, options);
  const sentences: ExtractedSentence[] = [];
  let paragraphIndex = 0;
  let currentSectionHeading = "";
  let activityCounter = 0;
  const codeMode = effectiveCodeMode(options);
  const readInlineQuizChoices = options.readInlineQuizChoices === true;
  const introducedCodeBlocks = new Set<Element>();
  const activityRecords = new Map<
    Element,
    {
      id: string;
      kind: NativeActivityKind;
      label: string;
      completed?: boolean;
      promptParts: string[];
      firstIdx: number;
      lastIdx: number;
    }
  >();

  for (const group of groups) {
    const actInfo = findNativeActivityAncestor(group.block, article);
    if (actInfo) {
      if (actInfo.kind === "code" && codeMode === "skip") {
        continue;
      }
      const allowBodyRead = actInfo.kind === "code" && codeMode === "read";
      if (!allowBodyRead && !isPromptElementInsideActivity(group.block, actInfo.containerEl, actInfo.label, actInfo.kind)) {
        continue;
      }
    }

    const { fullText, segments } = buildSegmentsFromNodes(group.nodes);
    if (!fullText.trim()) continue;

    const headingMeta = detectHeadingMeta(group.block, article);
    const { normalized, toRawOffset } = normalizeWithOffsetMap(fullText);
    if (!normalized.trim()) continue;

    if (
      typeof group.block.closest === "function" &&
      group.block.closest("[data-must-read]") &&
      /^(optional reading|mandatory reading|about \d+ min|open reading)$/i.test(normalized.trim())
    ) {
      continue;
    }

    if (actInfo?.kind === "diagram" && isRedundantVisualTitle(normalized, currentSectionHeading, actInfo.label)) {
      // The pause still happens: the diagram is picked up as a standalone visual below.
      continue;
    }

    if (headingMeta.isHeading && (headingMeta.headingLevel ?? 9) <= 3) {
      currentSectionHeading = normalized.trim();
    }

    const sentenceSpans = segmentSentences(normalized);
    if (sentenceSpans.length === 0) continue;

    const cleanParagraph = normalized.trim();

    for (const span of sentenceSpans) {
      const sentenceText = span.text;
      if (!/[\p{L}\p{N}]/u.test(sentenceText)) continue;

      const rawStart = toRawOffset[span.start] ?? 0;
      const lastNormIdx = Math.max(span.start, span.end - 1);
      const rawEnd = (toRawOffset[lastNormIdx] ?? rawStart) + 1;

      const words = segmentWords(sentenceText).map((w) => {
        const wNormStart = span.start + w.start;
        const wNormEnd = span.start + w.end;
        const wRawStart = (toRawOffset[wNormStart] ?? rawStart) - rawStart;
        const wRawLast = (toRawOffset[Math.max(wNormStart, wNormEnd - 1)] ?? rawStart) - rawStart;
        return {
          ...w,
          start: w.start,
          end: w.end,
          domStart: Math.max(0, wRawStart),
          domEnd: Math.max(0, wRawLast + 1),
        };
      });

      let spokenText: string | undefined;
      if (actInfo?.kind === "code" && codeMode === "read") {
        spokenText = codeLineToSpeech(sentenceText);
        if (!introducedCodeBlocks.has(actInfo.containerEl)) {
          introducedCodeBlocks.add(actInfo.containerEl);
          const badge = actInfo.containerEl.querySelector?.(".code-block-lang")?.textContent;
          spokenText = `${codeIntroSpeech(badge)} ${spokenText}`.trim();
        }
        if (spokenText === sentenceText) spokenText = undefined;
      }

      const sentIdx = sentences.length;
      sentences.push({
        ...(spokenText ? { spokenText } : {}),
        index: sentIdx,
        text: sentenceText,
        words,
        paragraphIndex,
        paragraphText: cleanParagraph,
        ...(currentSectionHeading ? { sectionHeading: currentSectionHeading } : {}),
        blockTag: headingMeta.blockTag,
        isHeading: headingMeta.isHeading,
        headingLevel: headingMeta.headingLevel,
        segments,
        startOffset: rawStart,
        endOffset: rawEnd,
      });

      if (actInfo && !(actInfo.kind === "code" && codeMode === "read")) {
        let rec = activityRecords.get(actInfo.containerEl);
        if (!rec) {
          const stableId = actInfo.containerEl.id || `native-act-${++activityCounter}`;
          rec = {
            id: stableId,
            kind: actInfo.kind,
            label: actInfo.label,
            ...(actInfo.completed ? { completed: true } : {}),
            promptParts: [],
            firstIdx: sentIdx,
            lastIdx: sentIdx,
          };
          activityRecords.set(actInfo.containerEl, rec);
        }
        rec.promptParts.push(sentenceText);
        rec.lastIdx = sentIdx;
      }
    }

    paragraphIndex++;
  }

  const appendActivityAnchor = (sentence: ExtractedSentence, anchor: NativeActivityAnchor) => {
    const existing = sentence.nativeActivities ? [...sentence.nativeActivities] : [];
    if (existing.some((item) => item.containerEl === anchor.containerEl)) return;
    existing.push(anchor);
    sentence.nativeActivities = existing;
    sentence.nativeActivity ??= existing[0];
  };

  for (const [containerEl, rec] of activityRecords.entries()) {
    const first = sentences[rec.firstIdx];
    if (
      first &&
      rec.kind !== "diagram" &&
      rec.kind !== "code" &&
      !rec.completed &&
      !first.activityIntro
    ) {
      first.activityIntro = { id: rec.id, kind: rec.kind, label: rec.label };
    }

    const target = sentences[rec.lastIdx];
    if (!target) continue;

    const titleFallback = containerEl.getAttribute("data-read-aloud-title")?.trim() || "";
    const promptText = (rec.promptParts.join(" ").trim() || titleFallback).slice(0, 600);
    const summary = extractBlockSummaryText(containerEl, rec.kind);

    if (readInlineQuizChoices && (rec.kind === "quiz" || rec.kind === "predict")) {
      const choices = extractQuizOptionLabels(containerEl);
      if (choices.length >= 2) {
        const spokenChoices = formatQuizChoicesSpeech(choices);
        if (spokenChoices) {
          target.spokenText = `${target.text} ${spokenChoices}`;
        }
      }
    }

    appendActivityAnchor(target, {
      id: rec.id,
      kind: rec.kind,
      label: rec.label,
      promptText,
      ...(summary ? { summary } : {}),
      containerEl,
      ...(rec.completed ? { completed: true } : {}),
    });
  }

  // Attach pause anchors for untitled diagrams (SVG-only Mermaid/BeatFrame) and bare fenced code blocks
  // onto the immediately preceding extracted sentence when no inner title sentence was emitted.
  const attachedContainers = new Set<Element>(activityRecords.keys());
  const standaloneContainers = collectStandaloneVisualAndCodeContainers(article, options, attachedContainers);
  const DOCUMENT_POSITION_PRECEDING = 2;

  for (const item of standaloneContainers) {
    if (typeof item.el.compareDocumentPosition !== "function") continue;
    let attachIdx = -1;
    for (let i = sentences.length - 1; i >= 0; i--) {
      const node = sentences[i]?.segments[0]?.node;
      if (!node) continue;
      if (item.el.compareDocumentPosition(node) & DOCUMENT_POSITION_PRECEDING) {
        attachIdx = i;
        break;
      }
    }
    if (attachIdx < 0) continue;
    const host = sentences[attachIdx];
    if (!host) continue;

    const title = item.el.getAttribute("data-read-aloud-title")?.trim() || item.label;
    const summary = extractBlockSummaryText(item.el, item.kind);
    appendActivityAnchor(host, {
      id: item.el.id || `native-act-${++activityCounter}`,
      kind: item.kind,
      label: item.label,
      promptText: title.slice(0, 600),
      ...(summary ? { summary } : {}),
      containerEl: item.el,
    });
  }

  return sentences;
}

export function createDomRange(
  doc: Document,
  segments: TextSegment[],
  startOffset: number,
  endOffset: number
): Range | null {
  if (segments.length === 0 || endOffset <= startOffset) return null;

  let startNode: Text | null = null;
  let startNodeOffset = 0;
  let endNode: Text | null = null;
  let endNodeOffset = 0;

  for (const seg of segments) {
    const segLen = seg.end - seg.start;
    if (!startNode && startOffset < seg.end) {
      startNode = seg.node;
      startNodeOffset = Math.max(0, Math.min(segLen, startOffset - seg.start));
    }
    if (endOffset <= seg.end) {
      endNode = seg.node;
      endNodeOffset = Math.max(0, Math.min(segLen, endOffset - seg.start));
      break;
    }
  }

  if (!startNode) {
    startNode = segments[0].node;
    startNodeOffset = 0;
  }
  if (!endNode) {
    const last = segments[segments.length - 1];
    endNode = last.node;
    endNodeOffset = last.end - last.start;
  }

  try {
    const range = doc.createRange();
    range.setStart(startNode, startNodeOffset);
    range.setEnd(endNode, endNodeOffset);
    return range;
  } catch {
    return null;
  }
}

export function createWordRange(doc: Document, sentence: ExtractedSentence, wordIndex: number): Range | null {
  const word = sentence.words[wordIndex];
  if (!word) return null;
  const localStart = word.domStart ?? word.start;
  const localEnd = word.domEnd ?? word.end;
  return createDomRange(doc, sentence.segments, sentence.startOffset + localStart, sentence.startOffset + localEnd);
}

/** Extracts sentences strictly within an existing DOM Range without altering DOM structure. */
export function extractRangeSentences(doc: Document, range: Range): ExtractedSentence[] {
  if (range.collapsed) return [];

  const root =
    range.commonAncestorContainer.nodeType === 1
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement ?? doc.body;
  if (!root) return [];

  const textNodes: Text[] = [];
  if (range.commonAncestorContainer.nodeType === 3) {
    textNodes.push(range.commonAncestorContainer as Text);
  } else {
    const SHOW_TEXT = typeof NodeFilter !== "undefined" ? NodeFilter.SHOW_TEXT : 4;
    const walker = doc.createTreeWalker(root, SHOW_TEXT);
    let n: Node | null;
    while ((n = walker.nextNode())) {
      if (range.intersectsNode(n)) textNodes.push(n as Text);
    }
  }

  let fullText = "";
  const segments: TextSegment[] = [];
  for (const node of textNodes) {
    if (!node.nodeValue) continue;
    const len = node.nodeValue.length;
    const nodeStart = node === range.startContainer ? range.startOffset : 0;
    const nodeEnd = node === range.endContainer ? range.endOffset : len;
    if (nodeEnd <= nodeStart) continue;
    const clean = node.nodeValue.replace(/[\r\n\t]/g, " ");
    const start = fullText.length;
    fullText += clean;
    segments.push({ node, start, end: fullText.length });
  }

  if (segments.length === 0) return [];

  let selStartInFull = 0;
  let selEndInFull = fullText.length;
  for (const seg of segments) {
    if (seg.node === range.startContainer) selStartInFull = seg.start + range.startOffset;
    if (seg.node === range.endContainer) selEndInFull = seg.start + range.endOffset;
  }

  const slicedRaw = fullText.slice(selStartInFull, selEndInFull);
  const { normalized, toRawOffset } = normalizeWithOffsetMap(slicedRaw);
  if (!normalized.trim()) return [];

  const spans = segmentSentences(normalized);
  const result: ExtractedSentence[] = [];
  const cleanParagraph = normalized.trim();

  for (const span of spans) {
    if (!/[\p{L}\p{N}]/u.test(span.text)) continue;
    const rawStart = selStartInFull + (toRawOffset[span.start] ?? 0);
    const lastNormIdx = Math.max(span.start, span.end - 1);
    const rawEnd = selStartInFull + (toRawOffset[lastNormIdx] ?? 0) + 1;

    const words = segmentWords(span.text).map((w) => {
      const wNormStart = span.start + w.start;
      const wNormEnd = span.start + w.end;
      const wRawStart = selStartInFull + (toRawOffset[wNormStart] ?? 0) - rawStart;
      const wRawLast = selStartInFull + (toRawOffset[Math.max(wNormStart, wNormEnd - 1)] ?? 0) - rawStart;
      return {
        ...w,
        start: w.start,
        end: w.end,
        domStart: Math.max(0, wRawStart),
        domEnd: Math.max(0, wRawLast + 1),
      };
    });

    result.push({
      index: result.length,
      text: span.text,
      words,
      paragraphIndex: 0,
      paragraphText: cleanParagraph,
      segments,
      startOffset: rawStart,
      endOffset: rawEnd,
    });
  }

  return result;
}

export function findSentenceAtPoint(
  doc: Document,
  sentences: ExtractedSentence[],
  clientX: number,
  clientY: number
): number {
  let targetNode: Node | null = null;
  let targetOffset = 0;

  const docAny = doc as unknown as {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };

  if (typeof docAny.caretRangeFromPoint === "function") {
    const r = docAny.caretRangeFromPoint(clientX, clientY);
    if (r) {
      targetNode = r.startContainer;
      targetOffset = r.startOffset;
    }
  } else if (typeof docAny.caretPositionFromPoint === "function") {
    const pos = docAny.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      targetNode = pos.offsetNode;
      targetOffset = pos.offset;
    }
  }

  if (!targetNode || targetNode.nodeType !== 3) return -1;

  for (const s of sentences) {
    for (const seg of s.segments) {
      if (seg.node === targetNode) {
        const globalOffset = seg.start + targetOffset;
        if (globalOffset >= s.startOffset && globalOffset <= s.endOffset) {
          return s.index;
        }
      }
    }
  }

  return -1;
}
