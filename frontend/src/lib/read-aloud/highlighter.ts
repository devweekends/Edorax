import { HIGHLIGHT_THEMES, type HighlightTheme } from "./types";

type HighlightConstructor = new (...ranges: AbstractRange[]) => Highlight;

interface CssWithHighlights {
  highlights?: Map<string, Highlight>;
}

const SENTENCE_HIGHLIGHT_NAME = "edorax-read-sentence";
const WORD_HIGHLIGHT_NAME = "edorax-read-word";

/** Opens any closed "Go deeper" fold around the sentence being read, so its highlight is visible. */
function openCollapsedGoDeeper(range: Range): void {
  let node: Node | null = range.startContainer;
  while (node) {
    if (node instanceof Element && node.tagName === "DETAILS" && node.hasAttribute("data-go-deeper")) {
      if (!node.hasAttribute("open")) node.setAttribute("open", "");
    }
    node = node.parentNode;
  }
}

/**
 * Draws active sentence and word highlights using the browser CSS Custom Highlight API
 * without mutating DOM nodes, falling back to fixed overlay boxes if unsupported.
 */
export class ChapterHighlighter {
  private fallbackContainer: HTMLDivElement | null = null;
  private currentSentenceRange: Range | null = null;
  private currentWordRange: Range | null = null;
  private currentTheme: HighlightTheme = "amber";
  private scrollEl: HTMLElement | null = null;
  private resizeHandler: (() => void) | null = null;
  private userScrollHandler: (() => void) | null = null;
  private userScrollPausedUntil = 0;
  private lastWordScrollAt = 0;

  constructor(scrollEl?: HTMLElement | null) {
    this.scrollEl = scrollEl ?? null;
    this.applyTheme("amber");
    if (typeof window !== "undefined") {
      this.userScrollHandler = () => {
        this.userScrollPausedUntil = Date.now() + 6000;
      };
      window.addEventListener("wheel", this.userScrollHandler, { capture: true, passive: true });
      window.addEventListener("touchmove", this.userScrollHandler, { capture: true, passive: true });
    }
  }

  public setScrollContainer(scrollEl: HTMLElement | null): void {
    this.scrollEl = scrollEl;
  }

  public resumeAutoScroll(): void {
    this.userScrollPausedUntil = 0;
  }

  private hasNativeHighlights(): boolean {
    const cssAny = typeof CSS !== "undefined" ? (CSS as unknown as CssWithHighlights) : undefined;
    const gHighlight = (globalThis as unknown as { Highlight?: HighlightConstructor }).Highlight;
    return Boolean(cssAny?.highlights && typeof gHighlight === "function");
  }

  public applyTheme(theme: HighlightTheme): void {
    this.currentTheme = theme;
    const palette = HIGHLIGHT_THEMES[theme] ?? HIGHLIGHT_THEMES.amber;
    if (typeof document !== "undefined" && document.documentElement) {
      const isDark = document.documentElement.classList.contains("dark");
      const root = document.documentElement.style;
      root.setProperty("--edorax-read-sentence-bg", isDark ? palette.darkSentenceBg : palette.sentenceBg);
      root.setProperty("--edorax-read-word-bg", isDark ? palette.darkWordBg : palette.wordBg);
      root.setProperty("--edorax-read-word-color", isDark ? palette.darkWordColor : palette.wordColor);
    }
    if (!this.hasNativeHighlights() && this.fallbackContainer) {
      this.renderFallbackOverlays();
    }
  }

  public highlightSentenceAndWord(
    sentenceRange: Range | null,
    wordRange: Range | null,
    autoScroll: boolean
  ): void {
    const sentenceChanged = sentenceRange !== this.currentSentenceRange;
    if (sentenceChanged && sentenceRange) openCollapsedGoDeeper(sentenceRange);
    this.currentSentenceRange = sentenceRange;
    this.currentWordRange = wordRange;

    if (this.hasNativeHighlights()) {
      const cssAny = CSS as unknown as CssWithHighlights;
      const HighlightCtor = (globalThis as unknown as { Highlight: HighlightConstructor }).Highlight;
      if (sentenceRange) {
        cssAny.highlights!.set(SENTENCE_HIGHLIGHT_NAME, new HighlightCtor(sentenceRange));
      } else {
        cssAny.highlights!.delete(SENTENCE_HIGHLIGHT_NAME);
      }
      if (wordRange) {
        cssAny.highlights!.set(WORD_HIGHLIGHT_NAME, new HighlightCtor(wordRange));
      } else {
        cssAny.highlights!.delete(WORD_HIGHLIGHT_NAME);
      }
    } else {
      this.renderFallbackOverlays();
    }

    if (autoScroll && sentenceRange && sentenceChanged) {
      this.scrollRangeIntoViewIfNeeded(sentenceRange);
    }
  }

  public highlightWordOnly(wordRange: Range | null, autoScroll = false): void {
    this.currentWordRange = wordRange;
    if (this.hasNativeHighlights()) {
      const cssAny = CSS as unknown as CssWithHighlights;
      const HighlightCtor = (globalThis as unknown as { Highlight: HighlightConstructor }).Highlight;
      if (wordRange) {
        cssAny.highlights!.set(WORD_HIGHLIGHT_NAME, new HighlightCtor(wordRange));
      } else {
        cssAny.highlights!.delete(WORD_HIGHLIGHT_NAME);
      }
    } else {
      this.renderFallbackOverlays();
    }

    if (autoScroll && wordRange) {
      const now = Date.now();
      if (now - this.lastWordScrollAt >= 450 && this.scrollRangeIntoViewIfNeeded(wordRange)) {
        this.lastWordScrollAt = now;
      }
    }
  }

  public clear(): void {
    this.currentSentenceRange = null;
    this.currentWordRange = null;
    if (this.hasNativeHighlights()) {
      const cssAny = CSS as unknown as CssWithHighlights;
      cssAny.highlights?.delete(SENTENCE_HIGHLIGHT_NAME);
      cssAny.highlights?.delete(WORD_HIGHLIGHT_NAME);
    }
    if (this.fallbackContainer) {
      this.fallbackContainer.innerHTML = "";
    }
  }

  public destroy(): void {
    this.clear();
    if (this.fallbackContainer) {
      this.fallbackContainer.remove();
      this.fallbackContainer = null;
    }
    if (this.resizeHandler && typeof window !== "undefined") {
      window.removeEventListener("scroll", this.resizeHandler, true);
      window.removeEventListener("resize", this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.userScrollHandler && typeof window !== "undefined") {
      window.removeEventListener("wheel", this.userScrollHandler, { capture: true });
      window.removeEventListener("touchmove", this.userScrollHandler, { capture: true });
      this.userScrollHandler = null;
    }
  }

  private scrollRangeIntoViewIfNeeded(range: Range): boolean {
    if (typeof window === "undefined") return false;
    if (Date.now() < this.userScrollPausedUntil) return false;
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return false;

    const scroller = this.scrollEl ?? this.findScrollableAncestor(range.startContainer);
    if (scroller && scroller.scrollHeight > scroller.clientHeight + 16) {
      const box = scroller.getBoundingClientRect();
      const vh = box.height || scroller.clientHeight;
      if (vh <= 0) return false;
      const topBound = box.top + vh * 0.14;
      const bottomBound = Math.max(topBound + 40, box.top + vh * 0.72);
      if (rect.top < topBound || rect.bottom > bottomBound) {
        const targetTop = Math.max(0, scroller.scrollTop + rect.top - box.top - vh * 0.3);
        scroller.scrollTo({ top: targetTop, behavior: "smooth" });
        return true;
      }
      return false;
    }

    const vh = window.innerHeight || document.documentElement.clientHeight;
    const topBound = vh * 0.14;
    const bottomBound = Math.max(topBound + 40, vh * 0.74);
    if (rect.top < topBound || rect.bottom > bottomBound) {
      const currentTop = document.scrollingElement?.scrollTop ?? window.scrollY ?? 0;
      const targetTop = Math.max(0, currentTop + rect.top - vh * 0.3);
      window.scrollTo({ top: targetTop, behavior: "smooth" });
      return true;
    }
    return false;
  }

  private findScrollableAncestor(node: Node | null): HTMLElement | null {
    if (typeof window === "undefined" || !node) return null;
    let el: Element | null = node instanceof Element ? node : node.parentElement;
    while (el && el !== document.documentElement) {
      const overflowY = window.getComputedStyle(el).overflowY;
      const scrollable = overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
      if (scrollable && el.scrollHeight > el.clientHeight + 24 && el.clientHeight >= 160) {
        return el as HTMLElement;
      }
      el = el.parentElement;
    }
    return null;
  }

  private ensureFallbackContainer(): HTMLDivElement {
    if (this.fallbackContainer) return this.fallbackContainer;
    const div = document.createElement("div");
    div.id = "edorax-read-fallback-highlights";
    div.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:35;overflow:hidden;";
    document.documentElement.appendChild(div);
    this.fallbackContainer = div;

    if (!this.resizeHandler && typeof window !== "undefined") {
      this.resizeHandler = () => this.renderFallbackOverlays();
      window.addEventListener("scroll", this.resizeHandler, true);
      window.addEventListener("resize", this.resizeHandler);
    }
    return div;
  }

  private renderFallbackOverlays(): void {
    const container = this.ensureFallbackContainer();
    container.innerHTML = "";
    const palette = HIGHLIGHT_THEMES[this.currentTheme] ?? HIGHLIGHT_THEMES.amber;
    const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
    const sBg = isDark ? palette.darkSentenceBg : palette.sentenceBg;
    const wBg = isDark ? palette.darkWordBg : palette.wordBg;

    const addRects = (range: Range | null, bg: string, radius: string) => {
      if (!range) return;
      for (const r of Array.from(range.getClientRects())) {
        if (r.width <= 0 || r.height <= 0) continue;
        const box = document.createElement("div");
        box.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;background:${bg};border-radius:${radius};pointer-events:none;`;
        container.appendChild(box);
      }
    };

    addRects(this.currentSentenceRange, sBg, "4px");
    addRects(this.currentWordRange, wBg, "3px");
  }
}
