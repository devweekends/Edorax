import type { ExtractedSentence, TextSegment } from "./types";

/** Where a text node sat when it was scanned: its place inside the closest element that saved highlights never replace. */
interface NodeAnchor {
  host: Element;
  offset: number;
  text: string;
}

/** Saved highlights are drawn as <mark class="hl-mark"> around split text nodes (see highlight-dom.ts). */
function isHighlightMark(el: Element): boolean {
  return el.tagName === "MARK" && el.classList.contains("hl-mark");
}

function hostOf(node: Text): Element | null {
  let el = node.parentElement;
  while (el && isHighlightMark(el)) el = el.parentElement;
  return el;
}

function textPositions(host: Element): { node: Text; start: number; end: number }[] {
  const out: { node: Text; start: number; end: number }[] = [];
  let length = 0;
  const visit = (parent: Node) => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === 3) {
        const start = length;
        length += (child.nodeValue ?? "").length;
        out.push({ node: child as Text, start, end: length });
      } else {
        visit(child);
      }
    }
  };
  visit(host);
  return out;
}

function isStale(segments: TextSegment[]): boolean {
  return segments.some(
    (seg) => !seg.node.isConnected || (seg.node.nodeValue ?? "").length !== seg.end - seg.start
  );
}

/**
 * Keeps scanned sentences pointing at the right text while the page is being read.
 * Drawing or removing a highlight splits and rejoins text nodes, but never changes the text itself, so each
 * segment can be found again from its position inside its host element. The sentence list, and with it the
 * reading position, stays as it was.
 */
export class SegmentAnchors {
  // Sentences of one paragraph share a single segments array, so anchors are kept per array.
  private anchors = new WeakMap<TextSegment[], NodeAnchor[]>();

  capture(sentences: ExtractedSentence[]): void {
    const positions = new Map<Element, Map<Text, number>>();
    for (const { segments } of sentences) {
      if (this.anchors.has(segments)) continue;
      const list: NodeAnchor[] = [];
      for (const { node } of segments) {
        const host = hostOf(node);
        if (!host) break;
        let starts = positions.get(host);
        if (!starts) {
          starts = new Map(textPositions(host).map((p) => [p.node, p.start]));
          positions.set(host, starts);
        }
        list.push({ host, offset: starts.get(node) ?? 0, text: node.nodeValue ?? "" });
      }
      if (list.length === segments.length) this.anchors.set(segments, list);
    }
  }

  /** Points stale sentences at the current text nodes. Returns true when anything changed. */
  restore(sentences: ExtractedSentence[]): boolean {
    const rebuilt = new Map<TextSegment[], TextSegment[] | null>();
    const changed: ExtractedSentence[] = [];
    for (const sentence of sentences) {
      const old = sentence.segments;
      if (!rebuilt.has(old)) rebuilt.set(old, isStale(old) ? this.rebuild(old) : null);
      const next = rebuilt.get(old);
      if (!next) continue;
      sentence.segments = next;
      changed.push(sentence);
    }
    this.capture(changed);
    return changed.length > 0;
  }

  private rebuild(segments: TextSegment[]): TextSegment[] | null {
    const anchors = this.anchors.get(segments);
    if (!anchors) return null;
    const next: TextSegment[] = [];
    const seen = new Set<Text>();
    for (const [i, { host, offset, text }] of anchors.entries()) {
      if (!host.isConnected) return null;
      const positions = textPositions(host);
      const hostText = positions.map((p) => p.node.nodeValue ?? "").join("");
      // The words themselves changed: leave the sentence alone rather than mark the wrong text.
      if (hostText.slice(offset, offset + text.length) !== text) return null;
      for (const p of positions) {
        if (p.end <= offset || p.start >= offset + text.length || p.end === p.start || seen.has(p.node)) continue;
        seen.add(p.node);
        const start = segments[i].start + p.start - offset;
        next.push({ node: p.node, start, end: start + p.end - p.start });
      }
    }
    return next.length > 0 ? next : null;
  }
}
