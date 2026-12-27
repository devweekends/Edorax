import type {
  ChapterDiagramData,
  ChapterDiagramNode,
  ChapterDiagramTone,
} from "@/shared/api/chapters";

const PALETTE = {
  bg: "#fffdf9",
  surface: "#ffffff",
  border: "#d6cfc2",
  text: "#1c1917",
  muted: "#6b655d",
  line: "#78716c",
  tones: {
    accent: { fill: "#fff1eb", stroke: "#e05a2b", text: "#9a3412", pill: "#e05a2b" },
    warm: { fill: "#fef3c7", stroke: "#d97706", text: "#92400e", pill: "#d97706" },
    cool: { fill: "#e0f2fe", stroke: "#0284c7", text: "#075985", pill: "#0284c7" },
    success: { fill: "#dcfce7", stroke: "#059669", text: "#065f46", pill: "#059669" },
    neutral: { fill: "#ffffff", stroke: "#c7bfb1", text: "#1c1917", pill: "#57534e" },
  } as Record<ChapterDiagramTone, { fill: string; stroke: string; text: string; pill: string }>,
};

function resolveTone(tone: string | undefined, fallback: ChapterDiagramTone = "neutral") {
  if (tone && Object.hasOwn(PALETTE.tones, tone)) {
    return PALETTE.tones[tone as ChapterDiagramTone];
  }
  return PALETTE.tones[fallback];
}

const FONT_STACK = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function wrapSvgLines(text: string, maxChars: number, maxLines = 3): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (word.length > maxChars && !current) {
      lines.push(word.slice(0, maxChars - 1) + "...");
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1]!;
    lines[maxLines - 1] =
      last.length > maxChars - 3 ? last.slice(0, maxChars - 3) + "..." : `${last}...`;
  }
  return lines;
}

function renderTextLines(
  lines: string[],
  x: number,
  startY: number,
  lineHeight: number,
  attrs: string
): string {
  return lines
    .map(
      (line, idx) =>
        `<text x="${x}" y="${startY + idx * lineHeight}" ${attrs}>${escapeXml(line)}</text>`
    )
    .join("");
}

function wrapSvgDocument(width: number, height: number, title: string, inner: string): string {
  const w = Math.max(360, Math.round(width));
  const h = Math.max(180, Math.round(height));
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeXml(title)}" style="display:block;max-width:100%;height:auto;font-family:${escapeXml(FONT_STACK)}">`,
    `<defs>`,
    `<marker id="edorax-diagram-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">`,
    `<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="${PALETTE.line}" />`,
    `</marker>`,
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" rx="12" fill="${PALETTE.bg}" />`,
    inner,
    `</svg>`,
  ].join("");
}

function renderFlowchartSvg(diagram: ChapterDiagramData): string {
  const nodes: ChapterDiagramNode[] = diagram.nodes ?? [];
  const edges = diagram.edges ?? [];
  if (nodes.length === 0) {
    return wrapSvgDocument(
      420,
      180,
      diagram.title,
      `<text x="210" y="95" text-anchor="middle" font-size="13" fill="${PALETTE.muted}">No flowchart nodes available.</text>`
    );
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const outgoing = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    inDegree.set(n.id, 0);
  }
  for (const e of edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to) || e.from === e.to) continue;
    outgoing.get(e.from)!.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const levelById = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      levelById.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    levelById.set(nodes[0]!.id, 0);
    queue.push(nodes[0]!.id);
  }

  const visitCount = new Map<string, number>();
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currLvl = levelById.get(curr) ?? 0;
    for (const nxt of outgoing.get(curr) ?? []) {
      const visits = (visitCount.get(nxt) ?? 0) + 1;
      visitCount.set(nxt, visits);
      if (visits > nodes.length) continue;
      const existing = levelById.get(nxt) ?? -1;
      if (currLvl + 1 > existing && currLvl + 1 < nodes.length + 2) {
        levelById.set(nxt, currLvl + 1);
        queue.push(nxt);
      }
    }
  }

  let fallbackLvl = 0;
  for (const lvl of levelById.values()) {
    if (lvl > fallbackLvl) fallbackLvl = lvl;
  }
  for (const n of nodes) {
    if (!levelById.has(n.id)) {
      levelById.set(n.id, ++fallbackLvl);
    }
  }

  const rowsMap = new Map<number, ChapterDiagramNode[]>();
  for (const n of nodes) {
    const lvl = levelById.get(n.id) ?? 0;
    if (!rowsMap.has(lvl)) rowsMap.set(lvl, []);
    rowsMap.get(lvl)!.push(n);
  }

  const sortedLevels = Array.from(rowsMap.keys()).sort((a, b) => a - b);
  const nodeW = 192;
  const gapX = 28;
  const gapY = 44;
  const padX = 32;
  const padY = 28;

  const maxRowCols = Math.max(1, ...sortedLevels.map((lvl) => rowsMap.get(lvl)!.length));
  const contentW = maxRowCols * nodeW + (maxRowCols - 1) * gapX;
  const width = Math.max(460, contentW + padX * 2);

  interface PlacedNode {
    node: ChapterDiagramNode;
    x: number;
    y: number;
    w: number;
    h: number;
    labelLines: string[];
    detailLines: string[];
  }

  const placedById = new Map<string, PlacedNode>();
  let cursorY = padY;

  for (const lvl of sortedLevels) {
    const rowNodes = rowsMap.get(lvl)!;
    const measured = rowNodes.map((node) => {
      const labelLines = wrapSvgLines(node.label, 22, 2);
      const detailLines = node.detail ? wrapSvgLines(node.detail, 26, 2) : [];
      const textH = labelLines.length * 16 + (detailLines.length > 0 ? detailLines.length * 14 + 4 : 0);
      const h = Math.max(node.shape === "diamond" ? 76 : 52, textH + 22);
      return { node, labelLines, detailLines, h };
    });

    const rowH = Math.max(...measured.map((m) => m.h));
    const rowTotalW = rowNodes.length * nodeW + (rowNodes.length - 1) * gapX;
    let cursorX = (width - rowTotalW) / 2;

    for (const m of measured) {
      placedById.set(m.node.id, {
        node: m.node,
        x: cursorX,
        y: cursorY + (rowH - m.h) / 2,
        w: nodeW,
        h: m.h,
        labelLines: m.labelLines,
        detailLines: m.detailLines,
      });
      cursorX += nodeW + gapX;
    }

    cursorY += rowH + gapY;
  }

  const height = cursorY - gapY + padY;
  const edgeParts: string[] = [];

  for (const e of edges) {
    const from = placedById.get(e.from);
    const to = placedById.get(e.to);
    if (!from || !to) continue;

    let pathD = "";
    let labelX = 0;
    let labelY = 0;

    if (Math.abs(from.y - to.y) < 12) {
      const goRight = to.x >= from.x;
      const x1 = goRight ? from.x + from.w : from.x;
      const y1 = from.y + from.h / 2;
      const x2 = goRight ? to.x - 4 : to.x + to.w + 4;
      const y2 = to.y + to.h / 2;
      const arch = -26;
      pathD = `M ${x1} ${y1} Q ${(x1 + x2) / 2} ${y1 + arch} ${x2} ${y2}`;
      labelX = (x1 + x2) / 2;
      labelY = y1 + arch / 2 - 4;
    } else if (from.y < to.y) {
      const x1 = from.x + from.w / 2;
      const y1 = from.y + from.h;
      const x2 = to.x + to.w / 2;
      const y2 = to.y - 4;
      const midY = (y1 + y2) / 2;
      pathD = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
      labelX = (x1 + x2) / 2;
      labelY = midY;
    } else {
      const x1 = from.x + from.w;
      const y1 = from.y + from.h / 2;
      const x2 = to.x + to.w + 4;
      const y2 = to.y + to.h / 2;
      const loopX = Math.max(x1, x2) + 28;
      pathD = `M ${x1} ${y1} C ${loopX} ${y1}, ${loopX} ${y2}, ${x2} ${y2}`;
      labelX = loopX - 6;
      labelY = (y1 + y2) / 2;
    }

    const dashAttr = e.dashed ? ` stroke-dasharray="5 4"` : "";
    edgeParts.push(
      `<path d="${pathD}" fill="none" stroke="${PALETTE.line}" stroke-width="1.65"${dashAttr} marker-end="url(#edorax-diagram-arrow)" />`
    );

    if (e.label) {
      const txt = e.label.slice(0, 26);
      const pillW = Math.max(38, txt.length * 6.5 + 14);
      edgeParts.push(
        `<rect x="${labelX - pillW / 2}" y="${labelY - 10}" width="${pillW}" height="19" rx="9.5" fill="${PALETTE.bg}" stroke="${PALETTE.border}" stroke-width="1" />`,
        `<text x="${labelX}" y="${labelY + 3}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${PALETTE.muted}">${escapeXml(txt)}</text>`
      );
    }
  }

  const nodeParts: string[] = [];
  for (const p of placedById.values()) {
    const tone = resolveTone(p.node.tone, "neutral");
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;

    if (p.node.shape === "diamond") {
      const pts = `${cx},${p.y} ${p.x + p.w},${cy} ${cx},${p.y + p.h} ${p.x},${cy}`;
      nodeParts.push(
        `<polygon points="${pts}" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6" />`
      );
    } else {
      const rx = p.node.shape === "pill" ? Math.min(26, p.h / 2) : p.node.shape === "rect" ? 4 : 10;
      nodeParts.push(
        `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${rx}" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6" />`
      );
    }

    const totalTextH =
      p.labelLines.length * 16 + (p.detailLines.length > 0 ? p.detailLines.length * 14 + 4 : 0);
    const firstY = cy - totalTextH / 2 + 12;

    nodeParts.push(
      renderTextLines(
        p.labelLines,
        cx,
        firstY,
        16,
        `text-anchor="middle" font-size="12.5" font-weight="700" fill="${tone.text}"`
      )
    );
    if (p.detailLines.length > 0) {
      nodeParts.push(
        renderTextLines(
          p.detailLines,
          cx,
          firstY + p.labelLines.length * 16 + 3,
          14,
          `text-anchor="middle" font-size="10.8" fill="${PALETTE.muted}"`
        )
      );
    }
  }

  return wrapSvgDocument(width, height, diagram.title, edgeParts.join("") + nodeParts.join(""));
}

function renderMindMapSvg(diagram: ChapterDiagramData): string {
  const branches = diagram.branches ?? [];
  const rootLabel = diagram.rootLabel || diagram.title || "Core Topic";
  if (branches.length === 0) {
    return wrapSvgDocument(
      420,
      180,
      diagram.title,
      `<text x="210" y="95" text-anchor="middle" font-size="13" fill="${PALETTE.muted}">No mind map branches available.</text>`
    );
  }

  const splitSides = branches.length >= 4;
  const rightBranches = splitSides ? branches.filter((_, i) => i % 2 === 0) : branches;
  const leftBranches = splitSides ? branches.filter((_, i) => i % 2 === 1) : [];

  interface MeasuredBranch {
    branch: (typeof branches)[number];
    branchLines: string[];
    branchH: number;
    children: Array<{ lines: string[]; h: number }>;
    subtreeH: number;
  }

  const measureSide = (sideList: typeof branches): MeasuredBranch[] =>
    sideList.map((b) => {
      const bLines = wrapSvgLines(b.label, 20, 2);
      const bH = Math.max(38, bLines.length * 15 + 16);
      const childGap = 8;
      const children = (b.children ?? []).map((c) => {
        const text = c.detail ? `${c.label}: ${c.detail}` : c.label;
        const lines = wrapSvgLines(text, 24, 2);
        const h = Math.max(30, lines.length * 13 + 12);
        return { lines, h };
      });
      const childrenTotalH =
        children.length > 0
          ? children.reduce((acc, c) => acc + c.h, 0) + (children.length - 1) * childGap
          : 0;
      const subtreeH = Math.max(bH, childrenTotalH) + 18;
      return { branch: b, branchLines: bLines, branchH: bH, children, subtreeH };
    });

  const rightMeasured = measureSide(rightBranches);
  const leftMeasured = measureSide(leftBranches);

  const rightTotalH = rightMeasured.reduce((acc, m) => acc + m.subtreeH, 0);
  const leftTotalH = leftMeasured.reduce((acc, m) => acc + m.subtreeH, 0);
  const contentH = Math.max(180, rightTotalH, leftTotalH);
  const padY = 26;
  const height = contentH + padY * 2;

  const rootLines = wrapSvgLines(rootLabel, 18, 3);
  const rootW = 166;
  const rootH = Math.max(58, rootLines.length * 16 + 22);
  const branchW = 162;
  const childW = 182;
  const rootToBranchGap = 44;
  const branchToChildGap = 34;

  const rootX = splitSides ? 28 + childW + branchToChildGap + branchW + rootToBranchGap : 28;
  const rootY = height / 2 - rootH / 2;
  const width = rootX + rootW + rootToBranchGap + branchW + branchToChildGap + childW + 28;

  const parts: string[] = [];

  const renderSide = (measuredList: MeasuredBranch[], dir: 1 | -1, totalSideH: number) => {
    let cursorY = (height - totalSideH) / 2;
    const rootAnchorX = dir === 1 ? rootX + rootW : rootX;
    const rootAnchorY = height / 2;

    for (const m of measuredList) {
      const tone = resolveTone(m.branch.tone, "cool");
      const subCenterY = cursorY + m.subtreeH / 2;
      const bx = dir === 1 ? rootAnchorX + rootToBranchGap : rootAnchorX - rootToBranchGap - branchW;
      const by = subCenterY - m.branchH / 2;
      const branchEdgeRootX = dir === 1 ? bx : bx + branchW;
      const cpx1 = rootAnchorX + dir * (rootToBranchGap * 0.55);
      const cpx2 = branchEdgeRootX - dir * (rootToBranchGap * 0.45);

      parts.push(
        `<path d="M ${rootAnchorX} ${rootAnchorY} C ${cpx1} ${rootAnchorY}, ${cpx2} ${subCenterY}, ${branchEdgeRootX} ${subCenterY}" fill="none" stroke="${tone.stroke}" stroke-width="2" />`,
        `<rect x="${bx}" y="${by}" width="${branchW}" height="${m.branchH}" rx="10" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6" />`,
        renderTextLines(
          m.branchLines,
          bx + branchW / 2,
          subCenterY - (m.branchLines.length * 15) / 2 + 11,
          15,
          `text-anchor="middle" font-size="12" font-weight="700" fill="${tone.text}"`
        )
      );

      if (m.children.length > 0) {
        const childGap = 8;
        const childrenTotal =
          m.children.reduce((acc, c) => acc + c.h, 0) + (m.children.length - 1) * childGap;
        let childY = subCenterY - childrenTotal / 2;
        const branchOutX = dir === 1 ? bx + branchW : bx;

        for (const c of m.children) {
          const cy = childY + c.h / 2;
          const cx = dir === 1 ? branchOutX + branchToChildGap : branchOutX - branchToChildGap - childW;
          const childInX = dir === 1 ? cx : cx + childW;
          const ccpx1 = branchOutX + dir * (branchToChildGap * 0.55);
          const ccpx2 = childInX - dir * (branchToChildGap * 0.45);

          parts.push(
            `<path d="M ${branchOutX} ${subCenterY} C ${ccpx1} ${subCenterY}, ${ccpx2} ${cy}, ${childInX} ${cy}" fill="none" stroke="${PALETTE.border}" stroke-width="1.4" />`,
            `<rect x="${cx}" y="${childY}" width="${childW}" height="${c.h}" rx="8" fill="${PALETTE.surface}" stroke="${PALETTE.border}" stroke-width="1.2" />`,
            renderTextLines(
              c.lines,
              cx + 10,
              cy - (c.lines.length * 13) / 2 + 10,
              13,
              `font-size="10.8" font-weight="500" fill="${PALETTE.text}"`
            )
          );
          childY += c.h + childGap;
        }
      }

      cursorY += m.subtreeH;
    }
  };

  renderSide(rightMeasured, 1, rightTotalH);
  if (leftMeasured.length > 0) {
    renderSide(leftMeasured, -1, leftTotalH);
  }

  const rootTone = PALETTE.tones.accent;
  parts.push(
    `<rect x="${rootX}" y="${rootY}" width="${rootW}" height="${rootH}" rx="16" fill="${rootTone.pill}" stroke="${rootTone.text}" stroke-width="1.6" />`,
    renderTextLines(
      rootLines,
      rootX + rootW / 2,
      rootY + rootH / 2 - (rootLines.length * 16) / 2 + 12,
      16,
      `text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff"`
    )
  );

  return wrapSvgDocument(width, height, diagram.title, parts.join(""));
}

function renderSequenceSvg(diagram: ChapterDiagramData): string {
  const steps = diagram.steps ?? [];
  const actors = (diagram.actors && diagram.actors.length > 0 ? diagram.actors : []).slice();
  for (const s of steps) {
    if (!actors.includes(s.from)) actors.push(s.from);
    if (!actors.includes(s.to)) actors.push(s.to);
  }
  if (actors.length === 0 || steps.length === 0) {
    return wrapSvgDocument(
      420,
      180,
      diagram.title,
      `<text x="210" y="95" text-anchor="middle" font-size="13" fill="${PALETTE.muted}">No sequence interactions available.</text>`
    );
  }

  const colSpacing = 175;
  const padX = 85;
  const width = Math.max(460, padX * 2 + (actors.length - 1) * colSpacing);
  const topBoxY = 24;
  const topBoxH = 42;
  const stepGap = 54;
  const firstStepY = topBoxY + topBoxH + 40;
  const bottomY = firstStepY + steps.length * stepGap;
  const height = bottomY + 26;

  const actorX = new Map<string, number>();
  actors.forEach((actor, idx) => {
    actorX.set(actor, padX + idx * colSpacing);
  });

  const parts: string[] = [];
  actors.forEach((actor, idx) => {
    const cx = actorX.get(actor)!;
    const tone = idx === 0 ? PALETTE.tones.accent : PALETTE.tones.cool;
    parts.push(
      `<line x1="${cx}" y1="${topBoxY + topBoxH}" x2="${cx}" y2="${bottomY}" stroke="${PALETTE.border}" stroke-width="1.5" stroke-dasharray="4 4" />`,
      `<rect x="${cx - 64}" y="${topBoxY}" width="128" height="${topBoxH}" rx="9" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.5" />`,
      `<text x="${cx}" y="${topBoxY + 25}" text-anchor="middle" font-size="12" font-weight="700" fill="${tone.text}">${escapeXml(actor.slice(0, 18))}</text>`
    );
  });

  steps.forEach((step, idx) => {
    const y = firstStepY + idx * stepGap;
    const x1 = actorX.get(step.from) ?? padX;
    const x2 = actorX.get(step.to) ?? padX;
    const dash = step.dashed ? ` stroke-dasharray="5 4"` : "";
    const msg = `${idx + 1}. ${step.label}`.slice(0, 44);

    if (Math.abs(x1 - x2) < 2) {
      parts.push(
        `<path d="M ${x1} ${y - 8} C ${x1 + 52} ${y - 8}, ${x1 + 52} ${y + 18}, ${x1 + 4} ${y + 18}" fill="none" stroke="${PALETTE.line}" stroke-width="1.65"${dash} marker-end="url(#edorax-diagram-arrow)" />`,
        `<text x="${x1 + 8}" y="${y - 14}" font-size="11" font-weight="600" fill="${PALETTE.text}">${escapeXml(msg)}</text>`
      );
    } else {
      const dir = x2 > x1 ? 1 : -1;
      const targetX = x2 - dir * 5;
      const midX = (x1 + x2) / 2;
      const pillW = Math.min(Math.abs(x2 - x1) + 28, Math.max(70, msg.length * 6.2 + 16));
      parts.push(
        `<line x1="${x1}" y1="${y}" x2="${targetX}" y2="${y}" stroke="${PALETTE.line}" stroke-width="1.75"${dash} marker-end="url(#edorax-diagram-arrow)" />`,
        `<rect x="${midX - pillW / 2}" y="${y - 22}" width="${pillW}" height="18" rx="6" fill="${PALETTE.bg}" />`,
        `<text x="${midX}" y="${y - 9}" text-anchor="middle" font-size="11" font-weight="600" fill="${PALETTE.text}">${escapeXml(msg)}</text>`
      );
    }
  });

  return wrapSvgDocument(width, height, diagram.title, parts.join(""));
}

function renderTimelineSvg(diagram: ChapterDiagramData): string {
  const events = diagram.events ?? [];
  if (events.length === 0) {
    return wrapSvgDocument(
      420,
      180,
      diagram.title,
      `<text x="210" y="95" text-anchor="middle" font-size="13" fill="${PALETTE.muted}">No timeline events available.</text>`
    );
  }

  const width = 560;
  const spineX = 96;
  const cardX = 132;
  const cardW = width - cardX - 24;
  const gapY = 16;
  let cursorY = 24;

  const measured = events.map((ev) => {
    const titleLines = wrapSvgLines(ev.title, 44, 2);
    const detailLines = ev.detail ? wrapSvgLines(ev.detail, 50, 3) : [];
    const h = Math.max(
      52,
      titleLines.length * 16 + (detailLines.length > 0 ? detailLines.length * 14 + 6 : 0) + 22
    );
    const y = cursorY;
    cursorY += h + gapY;
    return { ev, titleLines, detailLines, y, h };
  });

  const height = cursorY - gapY + 24;
  const firstMidY = measured[0]!.y + measured[0]!.h / 2;
  const lastMidY = measured[measured.length - 1]!.y + measured[measured.length - 1]!.h / 2;

  const parts: string[] = [
    `<line x1="${spineX}" y1="${firstMidY}" x2="${spineX}" y2="${lastMidY}" stroke="${PALETTE.tones.accent.stroke}" stroke-width="2.5" />`,
  ];

  measured.forEach((item, idx) => {
    const midY = item.y + item.h / 2;
    const tone = idx === 0 ? PALETTE.tones.accent : PALETTE.tones.neutral;
    const markerText = item.ev.marker.slice(0, 12);
    const badgeW = Math.max(58, markerText.length * 6.8 + 14);

    parts.push(
      `<line x1="${spineX}" y1="${midY}" x2="${cardX}" y2="${midY}" stroke="${PALETTE.border}" stroke-width="1.5" />`,
      `<rect x="${spineX - badgeW / 2}" y="${midY - 12}" width="${badgeW}" height="24" rx="12" fill="${PALETTE.tones.accent.pill}" />`,
      `<text x="${spineX}" y="${midY + 4}" text-anchor="middle" font-size="10.8" font-weight="700" fill="#ffffff">${escapeXml(markerText)}</text>`,
      `<rect x="${cardX}" y="${item.y}" width="${cardW}" height="${item.h}" rx="10" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.4" />`,
      renderTextLines(
        item.titleLines,
        cardX + 14,
        item.y + 22,
        16,
        `font-size="12.5" font-weight="700" fill="${PALETTE.text}"`
      )
    );

    if (item.detailLines.length > 0) {
      parts.push(
        renderTextLines(
          item.detailLines,
          cardX + 14,
          item.y + 22 + item.titleLines.length * 16 + 3,
          14,
          `font-size="11.2" fill="${PALETTE.muted}"`
        )
      );
    }
  });

  return wrapSvgDocument(width, height, diagram.title, parts.join(""));
}

function renderComparisonSvg(diagram: ChapterDiagramData): string {
  const columns = diagram.columns ?? [];
  if (columns.length === 0) {
    return wrapSvgDocument(
      420,
      180,
      diagram.title,
      `<text x="210" y="95" text-anchor="middle" font-size="13" fill="${PALETTE.muted}">No comparison columns available.</text>`
    );
  }

  const colW = columns.length >= 3 ? 196 : 244;
  const gapX = 16;
  const padX = 24;
  const padY = 24;
  const headerH = 44;
  const width = padX * 2 + columns.length * colW + (columns.length - 1) * gapX;
  const maxChars = columns.length >= 3 ? 25 : 32;

  const colMeasured = columns.map((col, idx) => {
    const titleLines = wrapSvgLines(col.title, maxChars - 2, 2);
    const rows = col.items.map((item) => {
      const lines = wrapSvgLines(item, maxChars, 3);
      return { lines, h: lines.length * 14 + 10 };
    });
    const bodyH = rows.reduce((acc, r) => acc + r.h, 0) + 18;
    const toneKeys: ChapterDiagramTone[] = ["accent", "cool", "success", "warm"];
    return {
      titleLines,
      rows,
      totalH: headerH + Math.max(60, bodyH),
      tone: PALETTE.tones[toneKeys[idx % toneKeys.length]!],
    };
  });

  const colH = Math.max(...colMeasured.map((c) => c.totalH));
  const height = padY * 2 + colH;
  const parts: string[] = [];

  colMeasured.forEach((col, cIdx) => {
    const x = padX + cIdx * (colW + gapX);
    const y = padY;
    parts.push(
      `<rect x="${x}" y="${y}" width="${colW}" height="${colH}" rx="12" fill="${PALETTE.surface}" stroke="${col.tone.stroke}" stroke-width="1.5" />`,
      `<path d="M ${x} ${y + 12} Q ${x} ${y} ${x + 12} ${y} L ${x + colW - 12} ${y} Q ${x + colW} ${y} ${x + colW} ${y + 12} L ${x + colW} ${y + headerH} L ${x} ${y + headerH} Z" fill="${col.tone.fill}" />`,
      `<line x1="${x}" y1="${y + headerH}" x2="${x + colW}" y2="${y + headerH}" stroke="${col.tone.stroke}" stroke-width="1.2" />`,
      renderTextLines(
        col.titleLines,
        x + colW / 2,
        y + (col.titleLines.length === 1 ? 27 : 20),
        15,
        `text-anchor="middle" font-size="12.5" font-weight="700" fill="${col.tone.text}"`
      )
    );

    let rowY = y + headerH + 18;
    for (const row of col.rows) {
      parts.push(
        `<circle cx="${x + 14}" cy="${rowY - 4}" r="3" fill="${col.tone.pill}" />`,
        renderTextLines(
          row.lines,
          x + 24,
          rowY,
          14,
          `font-size="11.4" fill="${PALETTE.text}"`
        )
      );
      rowY += row.h;
    }
  });

  return wrapSvgDocument(width, height, diagram.title, parts.join(""));
}

/** Renders any structured chapter diagram into self-contained, XML-escaped SVG markup. */
export function renderTutorDiagramSvg(diagram: ChapterDiagramData): string {
  switch (diagram.kind) {
    case "flowchart":
      return renderFlowchartSvg(diagram);
    case "mindmap":
      return renderMindMapSvg(diagram);
    case "sequence":
      return renderSequenceSvg(diagram);
    case "timeline":
      return renderTimelineSvg(diagram);
    case "comparison":
      return renderComparisonSvg(diagram);
  }
}

/** Converts an SVG string into an embeddable image data URL (never uses innerHTML). */
export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Formats a generated diagram into a concise text note for saving in the chapter notebook. */
export function diagramToNoteText(diagram: ChapterDiagramData): string {
  const lines = [`[${diagram.kind.toUpperCase()} DIAGRAM] ${diagram.title}`];
  if (diagram.summary) lines.push(diagram.summary);
  if (diagram.kind === "flowchart" && diagram.nodes?.length) {
    lines.push("Steps: " + diagram.nodes.map((n) => n.label).join(" -> "));
  } else if (diagram.kind === "mindmap" && diagram.branches?.length) {
    for (const b of diagram.branches) {
      const children = b.children?.map((c) => c.label).join(", ");
      lines.push(`- ${b.label}${children ? `: ${children}` : ""}`);
    }
  } else if (diagram.kind === "sequence" && diagram.steps?.length) {
    for (const s of diagram.steps) {
      lines.push(`- ${s.from} -> ${s.to}: ${s.label}`);
    }
  } else if (diagram.kind === "timeline" && diagram.events?.length) {
    for (const ev of diagram.events) {
      lines.push(`- ${ev.marker}: ${ev.title}`);
    }
  } else if (diagram.kind === "comparison" && diagram.columns?.length) {
    for (const col of diagram.columns) {
      lines.push(`- ${col.title}: ${col.items.join("; ")}`);
    }
  }
  return lines.join("\n").slice(0, 4800);
}
