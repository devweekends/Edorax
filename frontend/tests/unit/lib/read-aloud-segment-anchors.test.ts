import { describe, expect, it } from "vitest";
import { SegmentAnchors } from "@/lib/read-aloud/segment-anchors";
import type { ExtractedSentence, TextSegment } from "@/lib/read-aloud/types";

// The unit tests run without a DOM, so this is the small part of one that text anchors use.
class FakeText {
  nodeType = 3;
  childNodes: FakeNode[] = [];
  parentElement: FakeElement | null = null;
  constructor(public nodeValue: string) {}
  get isConnected(): boolean {
    return this.parentElement?.isConnected ?? false;
  }
}

class FakeElement {
  nodeType = 1;
  childNodes: FakeNode[] = [];
  parentElement: FakeElement | null = null;
  constructor(public tagName: string, private className = "", private isRoot = false) {}
  get classList() {
    return { contains: (name: string) => this.className.split(" ").includes(name) };
  }
  get isConnected(): boolean {
    return this.isRoot || (this.parentElement?.isConnected ?? false);
  }
  setChildren(...nodes: FakeNode[]) {
    for (const node of this.childNodes) node.parentElement = null;
    this.childNodes = nodes;
    for (const node of nodes) node.parentElement = this;
  }
}

type FakeNode = FakeText | FakeElement;

const mark = (text: FakeText) => {
  const el = new FakeElement("MARK", "hl-mark cursor-pointer");
  el.setChildren(text);
  return el;
};

const segmentsOf = (...nodes: FakeText[]): TextSegment[] => {
  let start = 0;
  return nodes.map((node) => {
    const seg = { node: node as unknown as Text, start, end: start + node.nodeValue.length };
    start = seg.end;
    return seg;
  });
};

const sentence = (segments: TextSegment[], startOffset: number, endOffset: number) =>
  ({ segments, startOffset, endOffset }) as unknown as ExtractedSentence;

/** The words a sentence points at, read from the live nodes the way createDomRange does. */
const textOf = (s: ExtractedSentence) =>
  s.segments
    .map((seg) => (seg.node.nodeValue ?? "").slice(Math.max(0, s.startOffset - seg.start), Math.max(0, s.endOffset - seg.start)))
    .join("");

const TEXT = "One two three. Four five six.";

function paragraph() {
  const p = new FakeElement("P", "", true);
  const node = new FakeText(TEXT);
  p.setChildren(node);
  const segments = segmentsOf(node);
  const sentences = [sentence(segments, 0, 14), sentence(segments, 15, 29)];
  const anchors = new SegmentAnchors();
  anchors.capture(sentences);
  return { p, node, sentences, anchors };
}

/** Draws a highlight on "two" as highlight-dom.ts does: the first text node is kept and shortened. */
function highlightTwo(p: FakeElement, node: FakeText) {
  node.nodeValue = "One ";
  p.setChildren(node, mark(new FakeText("two")), new FakeText(" three. Four five six."));
}

describe("SegmentAnchors", () => {
  it("does nothing while the text nodes are untouched", () => {
    const { sentences, anchors } = paragraph();
    const before = sentences[0].segments;
    expect(anchors.restore(sentences)).toBe(false);
    expect(sentences[0].segments).toBe(before);
  });

  it("finds every sentence of a paragraph again after a highlight splits it", () => {
    const { p, node, sentences, anchors } = paragraph();
    highlightTwo(p, node);
    expect(anchors.restore(sentences)).toBe(true);
    expect(sentences.map(textOf)).toEqual(["One two three.", "Four five six."]);
    expect(sentences[0].segments).toHaveLength(3);
    expect(sentences[0].segments).toBe(sentences[1].segments);
    expect(anchors.restore(sentences)).toBe(false);
  });

  it("follows a second highlight, and the removal of both", () => {
    const { p, node, sentences, anchors } = paragraph();
    highlightTwo(p, node);
    anchors.restore(sentences);
    p.setChildren(node, mark(new FakeText("two")), new FakeText(" three. "), mark(new FakeText("Four")), new FakeText(" five six."));
    expect(anchors.restore(sentences)).toBe(true);
    expect(sentences.map(textOf)).toEqual(["One two three.", "Four five six."]);

    node.nodeValue = TEXT;
    p.setChildren(node);
    expect(anchors.restore(sentences)).toBe(true);
    expect(sentences.map(textOf)).toEqual(["One two three.", "Four five six."]);
    expect(sentences[0].segments).toHaveLength(1);
  });

  it("works when the sentence was scanned with a highlight already in it", () => {
    const p = new FakeElement("P", "", true);
    const first = new FakeText("One ");
    const marked = new FakeText("two");
    const rest = new FakeText(" three.");
    p.setChildren(first, mark(marked), rest);
    const s = sentence(segmentsOf(first, marked, rest), 0, 14);
    const anchors = new SegmentAnchors();
    anchors.capture([s]);

    first.nodeValue = "One two three.";
    p.setChildren(first);
    expect(anchors.restore([s])).toBe(true);
    expect(textOf(s)).toBe("One two three.");
  });

  it("keeps inline elements apart when only one of them is highlighted", () => {
    const p = new FakeElement("P", "", true);
    const lead = new FakeText("Use ");
    const strong = new FakeElement("STRONG");
    const bold = new FakeText("one cache");
    const tail = new FakeText(" here.");
    strong.setChildren(bold);
    p.setChildren(lead, strong, tail);
    const s = sentence(segmentsOf(lead, bold, tail), 0, 19);
    const anchors = new SegmentAnchors();
    anchors.capture([s]);

    bold.nodeValue = "one ";
    strong.setChildren(bold, mark(new FakeText("cache")));
    expect(anchors.restore([s])).toBe(true);
    expect(textOf(s)).toBe("Use one cache here.");
  });

  it("leaves a sentence alone when its words changed or it left the page", () => {
    const { p, node, sentences, anchors } = paragraph();
    const before = sentences[0].segments;
    node.nodeValue = "Other words";
    expect(anchors.restore(sentences)).toBe(false);
    p.setChildren();
    expect(anchors.restore(sentences)).toBe(false);
    expect(sentences[0].segments).toBe(before);
  });
});
