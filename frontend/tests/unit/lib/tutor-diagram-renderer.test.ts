import { describe, expect, it } from "vitest";
import { diagramToNoteText, renderTutorDiagramSvg, svgToDataUrl } from "@/lib/tutor-diagram-renderer";

describe("tutor diagram SVG renderer", () => {
  it("renders valid, XML-escaped SVGs across all five diagram kinds", () => {
    const flowSvg = renderTutorDiagramSvg({
      kind: "flowchart",
      title: "Request <Flow> & Check",
      summary: "Passes validation.",
      nodes: [
        { id: "n1", label: "Receive <req>", shape: "pill", tone: "accent" },
        { id: "n2", label: "Validate & Store", shape: "diamond", tone: "cool" },
      ],
      edges: [{ from: "n1", to: "n2", label: "check" }],
    });
    expect(flowSvg).toContain("<svg");
    expect(flowSvg).toContain("Receive &lt;req&gt;");
    expect(flowSvg).toContain("Validate &amp; Store");
    expect(svgToDataUrl(flowSvg).startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);

    const mindSvg = renderTutorDiagramSvg({
      kind: "mindmap",
      title: "Queues",
      rootLabel: "Message Queues",
      branches: [
        { label: "Delivery", tone: "accent", children: [{ label: "At least once" }] },
        { label: "Retries", tone: "cool", children: [{ label: "Backoff" }] },
        { label: "Ordering", tone: "success", children: [{ label: "Partitions" }] },
        { label: "Failures", tone: "warm", children: [{ label: "DLQ" }] },
      ],
    });
    expect(mindSvg).toContain("Message Queues");

    const seqSvg = renderTutorDiagramSvg({
      kind: "sequence",
      title: "Checkout",
      actors: ["Client", "API"],
      steps: [{ from: "Client", to: "API", label: "POST /orders", dashed: false }],
    });
    expect(seqSvg).toContain("POST /orders");

    const timeSvg = renderTutorDiagramSvg({
      kind: "timeline",
      title: "Deploy",
      events: [{ marker: "Step 1", title: "Build", detail: "Run checks" }],
    });
    expect(timeSvg).toContain("Build");

    const cmpSvg = renderTutorDiagramSvg({
      kind: "comparison",
      title: "Cache vs DB",
      columns: [
        { title: "Cache", items: ["Sub-ms reads"] },
        { title: "Database", items: ["Durable source"] },
      ],
    });
    expect(cmpSvg).toContain("Cache");
  });

  it("formats a diagram summary into clean note text", () => {
    const note = diagramToNoteText({
      kind: "comparison",
      title: "Sync vs Async",
      summary: "Tradeoff overview",
      columns: [
        { title: "Sync", items: ["Immediate response"] },
        { title: "Async", items: ["Queued worker"] },
      ],
    });
    expect(note).toContain("[COMPARISON DIAGRAM] Sync vs Async");
    expect(note).toContain("Sync: Immediate response");
  });
});
