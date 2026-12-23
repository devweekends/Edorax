"use client";

// The interactive HLD lab board: a small architecture editor and a runner.
//
// Layout: the component palette on the left, the canvas in the middle, and the
// brief, live numbers and checks underneath. Component settings are not on the
// page: hover or focus a component and a small settings icon appears on it;
// clicking it opens one dark drawer on the right (a bottom sheet on a phone).
//
// Drag components from the palette onto the canvas, link them by dragging from a
// dot on one to a dot on another (only links the catalog allows), then press Run.
// Run plays the design through every scenario of the challenge (peak traffic,
// then each failure), shows the traffic, saturation and failures on the board,
// and lists every check as pass or fail with the value measured.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  ConnectionMode,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getSmoothStepPath,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useViewport,
  type Connection,
  type Edge,
  type EdgeProps,
  type FinalConnectionState,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { ComponentKind } from "./catalog";
import { COMPONENT_CATALOG, SIZE_CATALOG, canConnect, isComponentKind, roleOf } from "./catalog";
import type { Board, HldLabSpec } from "./types";
import { initialControls, type BoardControls, type NodeConfig } from "./hld-board-model";
import type { EdgePart, ModelResult, TierLoad } from "./tiered-architecture";
import { runChallenge, runModel } from "./challenge";
import { ResultsDialog, RunPanel, PHASE_MS, type RunState } from "./RunPanel";
import { SettingsDrawer, anchorStyle, cacheSentence } from "./SettingsDrawer";
import { CompareView, ConfirmBar, PartExplainer, PartList } from "./SolutionPanel";
import { compareDesigns, type CompareResult } from "./solution";
import { BOARD_CSS, RED, ROLE_LABEL, colorOf, paletteFor, tint } from "./board-style";
import { NamesProvider, useNames } from "./names-context";
import { KindGlyph } from "./Glyph";
import { NodeCard, WireTag } from "../lab-ui";
import type { GhostState } from "./solution";

const DRAG_TYPE = "application/x-lab-kind";
const HEAD_BTN = "rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)]";
const NODE_W = 176;
const NODE_H = 104;
const EMPTY_SET: Set<string> = new Set();

type TierData = { kind: ComponentKind };
type Ctx = {
  tiers: Map<string, TierLoad>;
  cfg: Record<string, NodeConfig>;
  reachable: Set<string>;
  selected: string | null;
  drawerId: string | null;
  /** Components the current scenario took down or thinned out. */
  hit: Set<string>;
  /** Parts armed to break on the next run. */
  armed: Set<string>;
  locked: boolean;
  /** A run is playing. */
  running: boolean;
  /** The blueprint ghost: how each reference part stands against the learner's design. */
  ghost?: Record<string, GhostState>;
  nameOf: (kind: ComponentKind) => string;
  sizeLabel: (kind: ComponentKind, sizeId: string) => string;
  /** The reference solution: the icon explains a part instead of opening its settings. */
  readOnly: boolean;
  openSettings: (id: string) => void;
  /** While hovering, the components related to the hovered one; others dim. */
  focus: Set<string> | null;
};
const BoardCtx = createContext<Ctx | null>(null);

const PORT =
  "!h-2 !w-2 !rounded-[2px] !border !border-[color:var(--lab-ink2)] transition-transform hover:!scale-[1.6] after:absolute after:-inset-3 after:content-['']";

function TierNode({ id, data }: NodeProps<Node<TierData>>) {
  const ctx = useContext(BoardCtx)!;
  const cfg = ctx.cfg[id] ?? {};
  const tier = ctx.tiers.get(id);
  const down = Boolean(cfg.down);
  const linked = ctx.reachable.has(id);
  const size = typeof cfg.size === "string" ? cfg.size : null;
  const count = typeof cfg.count === "number" ? cfg.count : typeof cfg.replicas === "number" ? cfg.replicas + 1 : typeof cfg.zones === "number" ? cfg.zones : 1;
  const load = tier && linked && !down && !tier.managed ? tier.utilisation : null;
  const units = tier && !tier.managed && linked ? tier.units : count;
  const color = colorOf(data.kind);
  const subtitle = size ? `${ctx.sizeLabel(data.kind, size)}${units > 1 ? ` x${units}` : ""}` : ROLE_LABEL[roleOf(data.kind)];
  return (
    <NodeCard
      name={ctx.nameOf(data.kind)}
      subtitle={subtitle}
      role={roleOf(data.kind)}
      color={color}
      units={units}
      load={load}
      lost={ctx.hit.has(id) && !down}
      down={down}
      armed={ctx.armed.has(id)}
      linked={linked}
      managed={Boolean(tier?.managed)}
      selected={ctx.selected === id}
      dimmed={ctx.focus != null && !ctx.focus.has(id)}
      open={ctx.drawerId === id}
      readOnly={ctx.readOnly}
      shaking={ctx.running && down}
      ghost={ctx.ghost?.[id]}
      note={tier?.note}
      caption={data.kind === "client" ? "where requests start" : undefined}
      title={tier?.cacheStats && linked && !down ? cacheSentence(tier.cacheStats) : undefined}
      tuneFor={id}
      tuneDisabled={ctx.locked}
      onTune={() => ctx.openSettings(id)}
    >
      <Handle type="source" id="t" position={Position.Top} className={PORT} style={{ backgroundColor: color }} />
      <Handle type="source" id="r" position={Position.Right} className={PORT} style={{ backgroundColor: color }} />
      <Handle type="source" id="l" position={Position.Left} className={PORT} style={{ backgroundColor: color }} />
      <Handle type="source" id="b" position={Position.Bottom} className={PORT} style={{ backgroundColor: color }} />
    </NodeCard>
  );
}
const nodeTypes = { tier: TierNode };

type FlowData = { color: string; state: "live" | "hot" | "dead"; flow: number; dim: boolean; parts: EdgePart[] };

/** How many signal packets ride a link: one for a trickle, up to four for a flood. */
function dotsFor(flow: number): number {
  if (flow < 1) return 0;
  return Math.min(4, Math.max(1, Math.ceil(Math.log10(flow + 1)) - 1));
}

/**
 * A link drawn as a cable: a wide casing, a core trace in the colour of the part it
 * leaves, small rectangular signal packets riding it (more for more traffic), and
 * one wire tag at the middle. A busy link is drawn with a double-dash pattern and a
 * dead one with sparse dots, so the state never depends on colour alone.
 */
function FlowEdge({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, selected, data }: EdgeProps<Edge<FlowData>>) {
  const [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 8 });
  const state = data?.state ?? "live";
  const color = state === "live" ? data?.color ?? "var(--lab-compute)" : RED;
  const fade = (data?.dim ? 0.2 : 1) * (state === "dead" ? 0.7 : 1);
  const dots = state === "dead" ? 0 : dotsFor(data?.flow ?? 0);
  const duration = state === "hot" ? 0.9 : 1.8;
  const dash = state === "dead" ? "2 5" : state === "hot" ? "10 3 2 3" : "8 5";
  return (
    <>
      <path d={path} fill="none" stroke="var(--lab-grid)" strokeWidth={selected ? 8 : 6} strokeLinecap="square" opacity={0.35 * fade} aria-hidden />
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={22}
        className={state === "dead" ? undefined : "lab-edge-live"}
        style={{
          stroke: color,
          strokeWidth: selected ? 3 : state === "hot" ? 3 : 2,
          strokeDasharray: dash,
          opacity: fade,
          transition: "opacity 0.2s ease, stroke 0.3s ease",
        }}
      />
      {Array.from({ length: dots }, (_, i) => (
        <rect key={i} x={-3} y={-1.25} width={6} height={2.5} rx={1} fill={color} opacity={fade} className="lab-packet" aria-hidden>
          <animateMotion dur={`${duration}s`} begin={`${-(duration / dots) * i}s`} repeatCount="indefinite" path={path} rotate="auto" />
        </rect>
      ))}
      {state !== "dead" && data && data.flow > 0 ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute transition-opacity"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, opacity: fade }}
          >
            <WireTag color={color} flow={data.flow} parts={data.parts} />
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
const edgeTypes = { flow: FlowEdge };

function defaultsFor(kind: ComponentKind): NodeConfig {
  const cfg: NodeConfig = {};
  for (const p of COMPONENT_CATALOG[kind].properties) cfg[p.id] = p.default;
  return cfg;
}

/**
 * Where a starting board's nodes go. A board authored as a grid (more than one
 * column and more than one row) keeps its shape; a single row or column is laid
 * out as a column, top to bottom, the way a request travels.
 */
function startPositions(nodes: Board["nodes"]): Map<string, { x: number; y: number }> {
  const columns = new Set(nodes.map((n) => n.x)).size;
  const rows = new Set(nodes.map((n) => n.y)).size;
  const grid = columns > 1 && rows > 1;
  return new Map(nodes.map((n, i) => [n.id, grid ? { x: n.x * 250 + 30, y: n.y * 160 + 20 } : { x: 80, y: i * 140 }]));
}

/**
 * Plain names or real AWS service names. Only the labels change, never the model.
 * It sits in the board's top bar in every view, so it is never more than one look away.
 */
function NamesToggle() {
  const names = useNames();
  return (
    <div
      role="group"
      aria-label="Component names"
      data-testid="names-toggle"
      title="Switch between plain names and AWS names"
      className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
    >
      <span className="flex overflow-hidden rounded-md border border-border bg-muted/60">
        {(["generic", "aws"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={names.mode === m}
            data-testid={`names-${m}`}
            onClick={() => names.setMode(m)}
            className={`px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)] ${names.mode === m ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
          >
            {m === "aws" ? "AWS" : "Plain"}
          </button>
        ))}
      </span>
    </div>
  );
}

/** Portable design snapshot saved per learner and restored across reloads or full-screen toggles. */
export interface HldBoardSnapshot {
  version: 1;
  board: Board;
  positions?: Record<string, { x: number; y: number }>;
  handles?: Record<string, [string, string]>;
  load?: number;
}

/** Validates an untrusted snapshot object before restoring it onto the board. */
export function parseHldSnapshot(raw: unknown): HldBoardSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1 || !obj.board || typeof obj.board !== "object") return null;
  const rawBoard = obj.board as Record<string, unknown>;
  if (!Array.isArray(rawBoard.nodes) || !Array.isArray(rawBoard.edges)) return null;

  const nodes: Board["nodes"] = [];
  const nodeIds = new Set<string>();
  for (const item of rawBoard.nodes) {
    if (!item || typeof item !== "object") return null;
    const n = item as Record<string, unknown>;
    if (typeof n.id !== "string" || !n.id || typeof n.kind !== "string" || !isComponentKind(n.kind)) return null;
    if (nodeIds.has(n.id)) return null;
    nodeIds.add(n.id);
    let props: Record<string, string | number> | undefined;
    if (n.props && typeof n.props === "object" && !Array.isArray(n.props)) {
      const cleanProps: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(n.props as Record<string, unknown>)) {
        if (typeof v === "string" || (typeof v === "number" && Number.isFinite(v))) {
          cleanProps[k] = v;
        }
      }
      if (Object.keys(cleanProps).length > 0) props = cleanProps;
    }
    nodes.push({
      id: n.id,
      kind: n.kind,
      x: typeof n.x === "number" && Number.isFinite(n.x) ? n.x : 0,
      y: typeof n.y === "number" && Number.isFinite(n.y) ? n.y : 0,
      ...(props ? { props } : {}),
    });
  }

  const edges: Board["edges"] = [];
  for (const item of rawBoard.edges) {
    if (!item || typeof item !== "object") return null;
    const e = item as Record<string, unknown>;
    if (typeof e.from !== "string" || typeof e.to !== "string") return null;
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) continue;
    edges.push({ from: e.from, to: e.to });
  }

  let positions: Record<string, { x: number; y: number }> | undefined;
  if (obj.positions && typeof obj.positions === "object" && !Array.isArray(obj.positions)) {
    const clean: Record<string, { x: number; y: number }> = {};
    for (const [id, val] of Object.entries(obj.positions as Record<string, unknown>)) {
      if (!nodeIds.has(id) || !val || typeof val !== "object") continue;
      const p = val as Record<string, unknown>;
      if (typeof p.x === "number" && Number.isFinite(p.x) && typeof p.y === "number" && Number.isFinite(p.y)) {
        clean[id] = { x: p.x, y: p.y };
      }
    }
    if (Object.keys(clean).length > 0) positions = clean;
  }

  let handles: Record<string, [string, string]> | undefined;
  if (obj.handles && typeof obj.handles === "object" && !Array.isArray(obj.handles)) {
    const clean: Record<string, [string, string]> = {};
    for (const [id, val] of Object.entries(obj.handles as Record<string, unknown>)) {
      if (Array.isArray(val) && val.length === 2 && typeof val[0] === "string" && typeof val[1] === "string") {
        clean[id] = [val[0], val[1]];
      }
    }
    if (Object.keys(clean).length > 0) handles = clean;
  }

  const load = typeof obj.load === "number" && Number.isFinite(obj.load) && obj.load > 0 ? obj.load : undefined;
  return { version: 1, board: { nodes, edges }, positions, handles, load };
}

interface HldEditorDraft {
  snapshot: HldBoardSnapshot;
  ranKey: string | null;
  armed: string[];
}

/** The outcome of one finished run, for hosts that react to it (the Edorax landing page or progress saving). */
export interface RunScore {
  passed: number;
  total: number;
  allPass: boolean;
  snapshot?: HldBoardSnapshot;
}

interface EditorProps {
  spec: HldLabSpec;
  initialDraft?: HldEditorDraft | null;
  onReset: () => void;
  /** The reference solution view: read-only, with an explanation per part. */
  solutionMode?: boolean;
  /** Called when the learner presses Run. */
  onRun?: () => void;
  /** Called when a run finishes, with how many checks passed. */
  onRunDone?: (score: RunScore) => void;
  /** Reports the learner's design as it changes, for the comparison. */
  onSnapshot?: (board: Board, load: number) => void;
  /** Reports the full editor draft so full-screen toggles keep every edit. */
  onDraftChange?: (draft: HldEditorDraft) => void;
  canOpenSolution?: boolean;
  onOpenSolution?: () => void;
  onBack?: () => void;
  onCopy?: () => void;
  onCompare?: () => void;
  compare?: CompareResult | null;
  onHideCompare?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

function Editor({ spec, initialDraft = null, onReset, solutionMode = false, onRun, onRunDone, onSnapshot, onDraftChange, canOpenSolution = false, onOpenSolution, onBack, onCopy, onCompare, compare, onHideCompare, isFullscreen = false, onToggleFullscreen }: EditorProps) {
  const readOnly = solutionMode;
  const [confirm, setConfirm] = useState<"solution" | "copy" | null>(null);
  const start: Board = initialDraft?.snapshot.board ?? spec.startingBoard ?? { nodes: [], edges: [] };
  const targets = useMemo(() => spec.levels[0]?.targets ?? {}, [spec]);
  const { screenToFlowPosition, fitView, setCenter, getZoom } = useReactFlow();
  const viewport = useViewport();
  const names = useNames();
  const seq = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);

  const [initialNodes] = useState<Node<TierData>[]>(() => {
    const at = startPositions(start.nodes);
    const savedPositions = initialDraft?.snapshot.positions;
    return start.nodes.map((n) => ({
      id: n.id,
      type: "tier",
      position: savedPositions?.[n.id] ?? at.get(n.id)!,
      width: NODE_W,
      height: NODE_H,
      data: { kind: n.kind },
    }));
  });
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<TierData>>(initialNodes);
  const [initialEdges] = useState<Edge[]>(() => {
    const savedHandles = initialDraft?.snapshot.handles;
    return start.edges.map((e) => {
      const id = `${e.from}-${e.to}`;
      const via = savedHandles?.[id] ?? e.via;
      return { id, source: e.from, target: e.to, sourceHandle: via?.[0] ?? "b", targetHandle: via?.[1] ?? "t" };
    });
  });
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);
  const [controls, setControls] = useState<BoardControls>(() =>
    initialControls(start, initialDraft?.snapshot.load ?? spec.levels[0]?.load ?? 1000),
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [paletteCollapsed, setPaletteCollapsed] = useState(false);
  // true: the tests panel is shown. false: closed to its tab. null: not chosen yet (a wide board shows it, a narrower one shows the tab).
  const [testsOpen, setTestsOpen] = useState<boolean | null>(null);
  // True while the components list is folded only to make room for the tests (see showTests).
  const foldedForTests = useRef(false);
  const [componentsOpen, setComponentsOpen] = useState(false);
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);
  const load = spec.challenge ? spec.challenge.peakLoad : controls.load;

  // The model only cares about structure and config, not node positions, so key it on those.
  const nodeKey = nodes.map((n) => `${n.id}:${n.data.kind}`).join("|");
  const edgeKey = edges.map((e) => `${e.source}>${e.target}`).join("|");
  const board: Board = useMemo(
    () => ({
      nodes: nodes.map((n) => ({ id: n.id, kind: n.data.kind, x: 0, y: 0, props: controls.perNode[n.id] })),
      edges: edges.map((e) => ({ from: e.source, to: e.target })),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodeKey, edgeKey, controls],
  );
  const result: ModelResult = useMemo(() => runModel(spec, board, load, targets), [spec, board, load, targets]);
  const report = useMemo(() => runChallenge(spec, board, load), [spec, board, load]);
  const designKey = useMemo(() => JSON.stringify([board.nodes.map((n) => [n.id, n.kind, n.props]), board.edges, load]), [board, load]);

  // ---- running the challenge -----------------------------------------------------
  const [runPhase, setRunPhase] = useState<number | null>(null);
  const [ranKey, setRanKey] = useState<string | null>(() => initialDraft?.ranKey ?? null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => clearTimers, []);

  // Break it only arms a part. The failure happens when the learner presses Run tests.
  const [armed, setArmed] = useState<Set<string>>(() => new Set(initialDraft?.armed ?? []));
  const [queuedRun, setQueuedRun] = useState(0);

  const buildSnapshot = useCallback((): HldBoardSnapshot => {
    const positions: Record<string, { x: number; y: number }> = {};
    for (const n of nodes) {
      positions[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
    }
    const handles: Record<string, [string, string]> = {};
    for (const e of edges) {
      handles[`${e.source}-${e.target}`] = [e.sourceHandle ?? "b", e.targetHandle ?? "t"];
    }
    return { version: 1, board, positions, handles, load };
  }, [nodes, edges, board, load]);

  const runState: RunState = runPhase !== null ? "running" : ranKey === null ? "idle" : ranKey === designKey ? "done" : "stale";
  const previousRunState = useRef<RunState>(runState);

  useEffect(() => {
    if (runState === "done" && previousRunState.current !== "done") {
      setResultsOpen(true);
      onRunDone?.({ passed: report.passed, total: report.total, allPass: report.allPass, snapshot: buildSnapshot() });
    }
    previousRunState.current = runState;
    // Only a change of run state should report; the report is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runState]);

  useEffect(() => { onSnapshot?.(board, load); }, [board, load, onSnapshot]);
  useEffect(() => {
    if (!onDraftChange) return;
    onDraftChange({ snapshot: buildSnapshot(), ranKey, armed: [...armed] });
  }, [buildSnapshot, ranKey, armed, onDraftChange]);

  const previousFullscreen = useRef(isFullscreen);
  useEffect(() => {
    if (isFullscreen !== previousFullscreen.current) {
      setChallengeOpen(false);
      setComponentsOpen(false);
      setTestsOpen(null);
      if (foldedForTests.current) {
        foldedForTests.current = false;
        setPaletteCollapsed(false);
      }
    }
    previousFullscreen.current = isFullscreen;
  }, [isFullscreen]);

  /** The only way a run starts: the Run tests key (or Run again in the results). */
  function startRun() {
    if (armed.size > 0) {
      // Apply the armed failures first; the run plays once the board has re-rendered with them.
      const ids = [...armed];
      setControls((c) => ({ ...c, perNode: { ...c.perNode, ...Object.fromEntries(ids.map((id) => [id, { ...c.perNode[id], down: 1 }])) } }));
      setArmed(new Set());
      setQueuedRun((n) => n + 1);
      return;
    }
    playRun();
  }
  useEffect(() => {
    if (queuedRun > 0) playRun();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedRun]);
  function playRun() {
    onRun?.();
    clearTimers();
    setResultsOpen(false);
    setDrawerId(null);
    setChallengeOpen(false);
    setComponentsOpen(false);
    setPreviewId(null);
    // Bring the tests into view so the checks can be watched as each scenario plays.
    showTests(true);
    const key = designKey;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setRanKey(key);
      return;
    }
    const total = report.phases.length;
    const step = (i: number) => {
      setRunPhase(i);
      timers.current.push(
        setTimeout(() => {
          if (i + 1 < total) step(i + 1);
          else { setRunPhase(null); setRanKey(key); }
        }, PHASE_MS),
      );
    };
    step(0);
  }
  function skipRun() {
    clearTimers();
    setRunPhase(null);
    setRanKey(designKey);
  }

  // What the board shows: the learner's design, or one scenario of the run.
  const view = runPhase !== null ? report.phases[runPhase] : previewId ? report.phases.find((p) => p.id === previewId) ?? null : null;
  const shownBoard = view ? view.board : board;
  const shownResult = view ? view.result : result;
  const shownCfg = useMemo<Record<string, NodeConfig>>(
    () => (view ? Object.fromEntries(view.board.nodes.map((n) => [n.id, (n.props ?? {}) as NodeConfig])) : controls.perNode),
    [view, controls.perNode],
  );
  const hit = useMemo(() => new Set(view?.hit ?? []), [view]);

  const reachable = useMemo(() => {
    const seen = new Set<string>();
    const next = new Map<string, string[]>();
    for (const e of shownBoard.edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
    const isDown = (id: string) => Boolean(shownCfg[id]?.down);
    const queue = shownBoard.nodes.filter((n) => n.kind === "client" && !isDown(n.id)).map((n) => n.id);
    queue.forEach((id) => seen.add(id));
    while (queue.length) {
      const id = queue.shift()!;
      for (const to of next.get(id) ?? []) if (!isDown(to) && !seen.has(to)) { seen.add(to); queue.push(to); }
    }
    return seen;
  }, [shownBoard, shownCfg]);

  // Hovering a component or link focuses it and its direct neighbours; the rest dims.
  const [hover, setHover] = useState<{ node?: string; edge?: string } | null>(null);
  const focus = useMemo(() => {
    if (!hover) return null;
    const ids = new Set<string>();
    for (const e of edges) {
      if (hover.edge === e.id || hover.node === e.source || hover.node === e.target) {
        ids.add(e.source);
        ids.add(e.target);
      }
    }
    if (hover.node) ids.add(hover.node);
    return ids;
  }, [hover, edges]);

  const openSettings = useCallback((id: string) => {
    setSelected(id);
    const opening = drawerId !== id;
    setDrawerId(opening ? id : null);
    // On a phone the cassette is a deck along the bottom: lift the part into the view above it.
    const node = nodes.find((n) => n.id === id);
    if (opening && node && (rootRef.current?.clientWidth ?? 1000) < 576) {
      const zoom = getZoom();
      setCenter(node.position.x + NODE_W / 2, node.position.y + NODE_H / 2 + 110 / zoom, { zoom, duration: 250 });
    }
  }, [drawerId, nodes, getZoom, setCenter]);
  function closeDrawer() {
    const id = drawerId;
    setDrawerId(null);
    if (id) requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>(`[data-settings-for="${CSS.escape(id)}"]`)?.focus());
  }
  const ctx: Ctx = useMemo(
    () => ({
      tiers: new Map(shownResult.tiers.map((t) => [t.id, t])), cfg: shownCfg, reachable, selected, drawerId, hit, armed: view ? EMPTY_SET : armed,
      locked: runPhase !== null, running: runPhase !== null, ghost: readOnly ? compare?.nodes : undefined, readOnly, openSettings, focus,
      nameOf: names.nameOf, sizeLabel: names.sizeText,
    }),
    [shownResult, shownCfg, reachable, selected, drawerId, hit, armed, view, runPhase, focus, readOnly, compare, names, openSettings],
  );

  const shownEdges: Edge<FlowData>[] = edges.map((e) => {
    const live = reachable.has(e.source) && reachable.has(e.target);
    const target = shownResult.tiers.find((t) => t.id === e.target);
    const state: FlowData["state"] = !live ? "dead" : target && target.utilisation >= 0.9 ? "hot" : "live";
    const sourceKind = nodes.find((n) => n.id === e.source)?.data.kind ?? "app-server";
    const color = state === "live" ? colorOf(sourceKind) : RED;
    const related = !hover || hover.edge === e.id || hover.node === e.source || hover.node === e.target;
    return {
      ...e,
      type: "flow",
      data: {
        color, state, flow: shownResult.edgeFlows[`${e.source}>${e.target}`] ?? 0, dim: !related,
        parts: shownResult.edgeParts[`${e.source}>${e.target}`] ?? [],
      },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 18, height: 18 },
    };
  });
  const palette = useMemo(() => paletteFor(spec.allowedComponents), [spec]);
  const running = runPhase !== null;
  /** No editing while a run plays, and none at all in the reference solution. */
  const locked = running || readOnly;

  function addNode(kind: ComponentKind, position?: { x: number; y: number }) {
    if (locked) return;
    seq.current += 1;
    const n = seq.current;
    const id = `${kind}-added-${n}`;
    const at = position ?? { x: 300 + Math.floor((n - 1) / 4) * 190, y: 20 + ((n - 1) % 4) * 130 };
    setNodes((ns) => [...ns, { id, type: "tier", position: at, width: NODE_W, height: NODE_H, data: { kind } }]);
    setControls((c) => ({ ...c, perNode: { ...c.perNode, [id]: defaultsFor(kind) } }));
    setSelected(id);
  }
  function removeNode(id: string) {
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    setSelected(null);
    setDrawerId(null);
    setArmed((a) => { if (!a.has(id)) return a; const next = new Set(a); next.delete(id); return next; });
  }
  const setProp = (id: string, key: string, value: number | string) =>
    setControls((c) => ({ ...c, perNode: { ...c.perNode, [id]: { ...c.perNode[id], [key]: value } } }));
  /** A part that is down comes back at once. A working part is only armed: it breaks on the next run. */
  const toggleDown = (id: string) => {
    if (controls.perNode[id]?.down) {
      setProp(id, "down", 0);
      return;
    }
    setArmed((a) => { const next = new Set(a); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const kind = event.dataTransfer.getData(DRAG_TYPE);
    if (!kind || !isComponentKind(kind)) return;
    const p = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    addNode(kind, { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 });
  };

  // Links can be drawn between any two dots in either direction; we orient each one
  // along the request flow the catalog allows, and refuse pairs that never talk.
  const kindOf = (id?: string | null): ComponentKind | undefined => nodes.find((n) => n.id === id)?.data.kind;
  const orient = (a?: string | null, b?: string | null) => {
    const ka = kindOf(a);
    const kb = kindOf(b);
    if (!a || !b || !ka || !kb || a === b) return null;
    if (canConnect(ka, kb)) return { source: a, target: b };
    if (canConnect(kb, ka)) return { source: b, target: a };
    return null;
  };
  const alreadyLinked = (s: string, t: string) =>
    edges.some((e) => (e.source === s && e.target === t) || (e.source === t && e.target === s));
  const reaches = (from: string, to: string) => {
    const seen = new Set([from]);
    const queue = [from];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (id === to) return true;
      for (const e of edges) if (e.source === id && !seen.has(e.target)) { seen.add(e.target); queue.push(e.target); }
    }
    return false;
  };
  const isValidConnection = (c: Connection | Edge) => {
    const o = orient(c.source, c.target);
    return o != null && !alreadyLinked(o.source, o.target) && !reaches(o.target, o.source);
  };
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3500);
  };
  const connect = (c: Connection) => {
    const o = orient(c.source, c.target);
    if (!o || alreadyLinked(o.source, o.target)) return;
    // Keep the sides the learner chose; if we flipped the link's direction, flip its sides too.
    const flipped = o.source !== c.source;
    const sourceHandle = (flipped ? c.targetHandle : c.sourceHandle) ?? "b";
    const targetHandle = (flipped ? c.sourceHandle : c.targetHandle) ?? "t";
    setEdges((es) => [...es, { id: `${o.source}-${o.target}`, source: o.source, target: o.target, sourceHandle, targetHandle }]);
  };
  const explainFailedLink = (from?: string | null, to?: string | null) => {
    const ka = kindOf(from);
    const kb = kindOf(to);
    if (!ka || !kb || from === to) return;
    const a = COMPONENT_CATALOG[ka].label;
    const b = COMPONENT_CATALOG[kb].label;
    const o = orient(from, to);
    flash(!o ? `${a} and ${b} can't be linked: requests never flow between them.` : alreadyLinked(o.source, o.target) ? `${a} and ${b} are already linked.` : `That link would make a loop.`);
  };

  useEffect(() => {
    // On a phone a wide design would shrink to unreadable text, so keep it readable and let the learner pan.
    const narrow = (rootRef.current?.clientWidth ?? 1000) < 520;
    const t = setTimeout(() => fitView({ padding: isFullscreen ? 0.16 : 0.12, maxZoom: 1, minZoom: narrow ? 0.55 : 0.35 }), isFullscreen ? 120 : 50);
    return () => clearTimeout(t);
  }, [fitView, isFullscreen]);

  // Board widths in px that match the @4xl (56rem) and @6xl (72rem) container steps the layout uses.
  const boardWidth = () => rootRef.current?.clientWidth ?? 0;
  const MEDIUM = 896;
  const WIDE = 1152;
  /** True when the open tests are a column beside the canvas, not a drawer or sheet over it. */
  const testsAreColumn = () => boardWidth() >= WIDE || (boardWidth() >= MEDIUM && (isFullscreen || paletteCollapsed));
  /** What the learner sees now. Until they choose, a wide inline board shows the tests and every other board shows the tab. */
  const testsShown = () => testsOpen ?? (!isFullscreen && boardWidth() >= WIDE);

  /**
   * Open or close the tests. On a medium board there is no room for the components list,
   * the canvas and the tests side by side, so the components list folds to its rail while
   * the tests are open and comes back when they close.
   */
  function showTests(open: boolean) {
    if (!isFullscreen && boardWidth() >= MEDIUM && boardWidth() < WIDE) {
      if (open && !paletteCollapsed) {
        foldedForTests.current = true;
        setPaletteCollapsed(true);
      } else if (!open && foldedForTests.current) {
        foldedForTests.current = false;
        setPaletteCollapsed(false);
      }
    }
    setTestsOpen(open);
  }

  // The canvas changes width when a side panel opens or closes: keep the whole design in view.
  const sidePanels = `${testsOpen}:${paletteCollapsed}`;
  const previousSidePanels = useRef(sidePanels);
  useEffect(() => {
    if (previousSidePanels.current === sidePanels) return;
    previousSidePanels.current = sidePanels;
    const t = setTimeout(() => fitView({ padding: isFullscreen ? 0.16 : 0.12, maxZoom: 1, minZoom: boardWidth() < 520 ? 0.55 : 0.35 }), 80);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidePanels, isFullscreen, fitView]);

  const onRootKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      if (resultsOpen) {
        e.stopPropagation();
        setResultsOpen(false);
      } else if (drawerId) {
        e.stopPropagation();
        closeDrawer();
      } else if (componentsOpen) {
        e.stopPropagation();
        setComponentsOpen(false);
      } else if (challengeOpen) {
        e.stopPropagation();
        setChallengeOpen(false);
      } else if (testsOpen && !testsAreColumn()) {
        // The tests are a drawer or sheet over the canvas here, so Esc closes them first.
        e.stopPropagation();
        showTests(false);
      } else if (isFullscreen && onToggleFullscreen) {
        e.stopPropagation();
        onToggleFullscreen();
      }
    }
  };

  const drawerNode = drawerId ? nodes.find((n) => n.id === drawerId) : null;
  const ran = runState === "done";
  const solution = spec.solution;
  // The cassette grows out beside its component: its position follows the node through pan and zoom.
  const anchor = drawerNode
    ? anchorStyle(
        `min(${Math.round((drawerNode.position.x + NODE_W) * viewport.zoom + viewport.x + 14)}px, calc(100% - 284px))`,
        `max(8px, min(${Math.round(drawerNode.position.y * viewport.zoom + viewport.y)}px, calc(100% - 430px)))`,
      )
    : undefined;
  const checkLabels = useMemo(() => Object.fromEntries(report.checks.map((c) => [c.id, c.label])), [report]);
  const testsCollapsed = testsOpen === false;
  // With the components list folded, an open tests panel is a column from 56rem up.
  const testsColumnFrom = testsOpen === true && paletteCollapsed ? "4xl" : "6xl";
  const gridColumns = paletteCollapsed
    ? testsCollapsed
      ? "@2xl:grid-cols-[48px_minmax(0,1fr)] @6xl:grid-cols-[48px_minmax(420px,1fr)_48px]"
      : testsOpen === true
        ? "@2xl:grid-cols-[48px_minmax(0,1fr)] @4xl:grid-cols-[48px_minmax(0,1fr)_370px] @6xl:grid-cols-[48px_minmax(420px,1fr)_370px]"
        : "@2xl:grid-cols-[48px_minmax(0,1fr)] @6xl:grid-cols-[48px_minmax(420px,1fr)_370px]"
    : testsCollapsed
      ? "@2xl:grid-cols-[224px_minmax(0,1fr)] @6xl:grid-cols-[224px_minmax(420px,1fr)_48px]"
      : "@2xl:grid-cols-[224px_minmax(0,1fr)] @6xl:grid-cols-[224px_minmax(420px,1fr)_370px]";

  return (
    <BoardCtx.Provider value={ctx}>
      <style>{BOARD_CSS}</style>
      <div ref={rootRef} onKeyDown={onRootKeyDown} className={`lab-board not-prose @container relative overflow-hidden rounded-xl border border-border bg-card text-card-foreground ${isFullscreen ? "" : "my-4"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3.5 py-2.5 text-foreground">
          <div className="flex min-w-0 items-center gap-2">
            {readOnly ? (
              <span className="shrink-0 rounded-sm bg-muted px-2 py-0.5 text-xs font-semibold text-foreground" data-testid="solution-badge">Reference solution</span>
            ) : null}
            {isFullscreen || readOnly ? (
              <span className="truncate text-sm font-semibold text-foreground">{spec.title}</span>
            ) : (
              <NamesToggle />
            )}
            {ran ? (
              <button
                type="button"
                onClick={() => setResultsOpen(true)}
                key={report.passed}
                className={`lab-mono rounded-md border px-2 py-1 text-xs font-semibold transition-colors hover:bg-muted ${report.allPass ? "border-[color:var(--lab-ok)]/40 bg-[color:var(--lab-ok)]/10 text-[color:var(--lab-ok-ink)]" : "border-[color:var(--lab-down)]/40 bg-[color:var(--lab-down-fill)]/40 text-[color:var(--lab-down-ink)]"}`}
                data-testid="score-chip"
                title="Open results"
              >
                {report.allPass ? `${report.total}/${report.total} passed` : `${report.passed}/${report.total} checks`}
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {isFullscreen && !readOnly ? (
              <>
                <button
                  type="button"
                  onClick={() => { setComponentsOpen((open) => !open); setChallengeOpen(false); }}
                  aria-expanded={componentsOpen}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)] ${componentsOpen ? "border-[color:var(--lab-accent)] bg-[color:var(--lab-accent)] text-[color:var(--lab-on-accent)]" : "border-border bg-card text-foreground hover:bg-muted"}`}
                >
                  <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 17h6M17 14v6" /></svg>
                  Components
                </button>
                <button
                  type="button"
                  onClick={() => { setChallengeOpen((open) => !open); setComponentsOpen(false); setTestsOpen(false); }}
                  aria-expanded={challengeOpen}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)] ${challengeOpen ? "border-[color:var(--lab-accent)] bg-[color:var(--lab-accent)] text-[color:var(--lab-on-accent)]" : "border-border bg-card text-foreground hover:bg-muted"}`}
                >
                  <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 4h6M9 8h6M7 3h10a2 2 0 0 1 2 2v14l-3-2-4 2-4-2-3 2V5a2 2 0 0 1 2-2Z" /></svg>
                  Brief
                </button>
              </>
            ) : null}
            {isFullscreen || readOnly ? <NamesToggle /> : null}
            {readOnly ? (
              <>
                <button type="button" onClick={onBack} className={HEAD_BTN}>Back to mine</button>
                <button type="button" onClick={onCompare} className={HEAD_BTN} data-testid="compare-button">Compare</button>
                <button type="button" onClick={() => setConfirm("copy")} disabled={running} className={`${HEAD_BTN} border border-border`} data-testid="copy-button">Copy to board</button>
              </>
            ) : (
              <>
                <button type="button" onClick={onReset} disabled={running} className={HEAD_BTN} title="Reset board">Reset</button>
                {solution && onOpenSolution && (!isFullscreen || canOpenSolution) ? (
                  <button
                    type="button"
                    onClick={() => setConfirm("solution")}
                    disabled={!canOpenSolution || running}
                    title={canOpenSolution ? "View reference solution" : "Run tests once to unlock solution"}
                    className={`${HEAD_BTN} border border-border`}
                    data-testid="solution-button"
                  >
                    Solution
                  </button>
                ) : null}
              </>
            )}
            {running ? (
              <button type="button" onClick={skipRun} className={`${HEAD_BTN} border border-border`}>Skip</button>
            ) : null}
            {onToggleFullscreen && !isFullscreen ? (
              <button
                type="button"
                onClick={onToggleFullscreen}
                className="flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)]"
                title="Expand to full screen"
                data-testid="fullscreen-button"
              >
                <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                </svg>
                <span>Full screen</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={startRun}
              disabled={running}
              data-testid="run-button"
              className="flex items-center gap-1.5 rounded-md bg-[color:var(--lab-accent)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--lab-on-accent)] transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)]"
            >
              <svg className="size-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="m8 5 11 7-11 7V5Z" /></svg>
              {running ? "Running…" : runState === "idle" ? "Run tests" : "Run again"}
              {armed.size > 0 && !running ? (
                <span className="rounded-sm bg-[color:var(--lab-down)] px-1.5 py-px text-[10px] font-semibold text-white" data-testid="armed-count" title={`${armed.size} armed to break on this run`}>
                  {armed.size} armed
                </span>
              ) : null}
            </button>
          </div>
        </div>

        {confirm === "solution" ? (
          <ConfirmBar
            message="Try once more, or see how it is solved?"
            no="Try once more"
            yes="Show the solution"
            onNo={() => setConfirm(null)}
            onYes={() => { setConfirm(null); onOpenSolution?.(); }}
          />
        ) : null}
        {confirm === "copy" ? (
          <ConfirmBar
            message="Replace your own design with the solution? Your board will be lost."
            no="Keep mine"
            yes="Replace my design"
            onNo={() => setConfirm(null)}
            onYes={() => { setConfirm(null); onCopy?.(); }}
          />
        ) : null}

        <div
          className={`relative grid grid-cols-1 overflow-hidden ${isFullscreen ? (testsOpen === true ? "@4xl:grid-cols-[minmax(0,1fr)_370px]" : "") : gridColumns} ${
            isFullscreen ? "h-[calc(100dvh-164px)] min-h-[420px]" : "@6xl:h-[680px]"
          }`}
        >
          {/* Full screen overlays open inside the work area, below the top bar however many rows it wraps to. */}
          {isFullscreen && componentsOpen && !readOnly ? (
            <aside className="custom-scrollbar absolute left-3 top-3 z-40 max-h-[calc(100%-24px)] w-[min(320px,calc(100%-24px))] overflow-y-auto rounded-xl border border-border bg-card shadow-lg" role="dialog" aria-label="Components">
              <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
                <span className="text-sm font-semibold text-foreground">Components</span>
                <button type="button" onClick={() => setComponentsOpen(false)} className="grid size-7 shrink-0 place-items-center rounded-md border border-border text-base text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close components">×</button>
              </div>
              <div className="space-y-4 p-3">
                {palette.map((group) => (
                  <section key={group.group}>
                    <h3 className="mb-1.5 px-1 text-xs font-medium text-muted-foreground">{group.group}</h3>
                    <div className="grid grid-cols-2 gap-1.5">
                      {group.kinds.map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          draggable={!locked}
                          disabled={locked}
                          onDragStart={(event) => { event.dataTransfer.setData(DRAG_TYPE, kind); event.dataTransfer.effectAllowed = "move"; }}
                          onClick={() => { addNode(kind); setComponentsOpen(false); }}
                          className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-left transition-colors hover:border-[color:var(--lab-accent)] hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-md" style={{ backgroundColor: tint(colorOf(kind), 14), color: colorOf(kind) }}><KindGlyph kind={kind} size={16} /></span>
                          <span className="text-xs font-medium leading-tight text-foreground">{names.nameOf(kind)}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </aside>
          ) : null}

          {isFullscreen && challengeOpen && !readOnly ? (
            <aside className="custom-scrollbar absolute right-3 top-3 z-40 max-h-[calc(100%-24px)] w-[min(380px,calc(100%-24px))] overflow-y-auto rounded-xl border border-border bg-card shadow-lg" role="dialog" aria-label="Challenge brief">
              <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">Brief</h2>
                <button type="button" onClick={() => setChallengeOpen(false)} className="grid size-7 shrink-0 place-items-center rounded-md border border-border text-base text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close brief">×</button>
              </div>
              <div className="space-y-4 p-4">
                <p className="text-sm leading-relaxed text-foreground">{names.text(spec.scenario)}</p>

                <div className="grid grid-cols-2 gap-2">
                  {typeof targets.rps === "number" ? <div className="rounded-lg border border-border bg-muted/40 p-2.5"><div className="text-xs text-muted-foreground">Traffic</div><div className="lab-mono mt-0.5 text-sm font-semibold text-foreground">{targets.rps.toLocaleString()} req/s</div></div> : null}
                  {typeof targets.p99Ms === "number" ? <div className="rounded-lg border border-border bg-muted/40 p-2.5"><div className="text-xs text-muted-foreground">p99 latency</div><div className="lab-mono mt-0.5 text-sm font-semibold text-foreground">&lt; {targets.p99Ms} ms</div></div> : null}
                  {typeof targets.availability === "number" ? <div className="rounded-lg border border-border bg-muted/40 p-2.5"><div className="text-xs text-muted-foreground">Availability</div><div className="lab-mono mt-0.5 text-sm font-semibold text-foreground">{(targets.availability * 100).toFixed(1)}%</div></div> : null}
                  {typeof targets.budgetPerHour === "number" ? <div className="rounded-lg border border-border bg-muted/40 p-2.5"><div className="text-xs text-muted-foreground">Budget</div><div className="lab-mono mt-0.5 text-sm font-semibold text-foreground">&lt; ${targets.budgetPerHour.toFixed(2)}/hr</div></div> : null}
                </div>

                {spec.hints.length > 0 ? (
                  <details className="rounded-lg border border-border bg-card px-3 py-2">
                    <summary className="cursor-pointer text-xs font-semibold text-foreground">Hints</summary>
                    <ul className="mt-2 space-y-1.5 pl-4 text-xs leading-5 text-muted-foreground">
                      {spec.hints.map((hint) => <li key={hint} className="list-disc">{names.text(hint)}</li>)}
                    </ul>
                  </details>
                ) : null}
              </div>
            </aside>
          ) : null}

          {/* Palette: a row you scroll on a phone, a column on a wider board. In the solution view, the list of parts. */}
          {!isFullscreen ? (paletteCollapsed ? (
            <div className="flex min-h-[48px] items-center justify-center border-b border-border bg-card @2xl:min-h-0 @2xl:border-b-0 @2xl:border-r @6xl:h-full" role="group" aria-label="Collapsed components sidebar">
              <button type="button" onClick={() => setPaletteCollapsed(false)} className="flex h-full w-full items-center justify-center gap-2 px-2 py-2 text-muted-foreground hover:bg-muted hover:text-foreground @2xl:flex-col" title="Expand components" aria-label="Expand components">
                <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m9 18 6-6-6-6" /><rect x="4" y="4" width="4" height="4" /><rect x="4" y="10" width="4" height="4" /><rect x="4" y="16" width="4" height="4" /></svg>
                <span className="text-xs font-medium @2xl:[writing-mode:vertical-rl]">Components</span>
              </button>
            </div>
          ) : readOnly && solution ? (
            <div className="relative min-w-0 @6xl:h-full">
              <button type="button" onClick={() => setPaletteCollapsed(true)} className="absolute right-2 top-2 z-10 flex size-7 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground" title="Collapse parts sidebar" aria-label="Collapse parts sidebar">
                <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m15 18-6-6 6-6" /></svg>
              </button>
              <PartList solution={solution} nodes={nodes.map((n) => ({ id: n.id, kind: n.data.kind }))} openId={drawerId} onOpen={openSettings} />
            </div>
          ) : (
          <div className="flex flex-col overflow-hidden border-b border-border bg-card p-3 @2xl:border-b-0 @2xl:border-r @6xl:h-full" role="group" aria-label="Components">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-foreground">Components</div>
              <button type="button" onClick={() => setPaletteCollapsed(true)} className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground" title="Collapse components" aria-label="Collapse components">
                <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m15 18-6-6 6-6" /></svg>
              </button>
            </div>
            <div className={`diagram-scroll-container custom-scrollbar flex gap-2 overflow-x-auto pb-1.5 @2xl:block @2xl:overflow-x-hidden @2xl:overflow-y-auto @2xl:pb-1 @2xl:pr-1 @6xl:min-h-0 @6xl:flex-1 @6xl:max-h-none ${isFullscreen ? "@2xl:max-h-[58vh]" : "@2xl:max-h-[540px]"}`}>
              {palette.map((grp) => (
                <div key={grp.group} className="flex shrink-0 items-start gap-1.5 @2xl:mb-3 @2xl:block">
                  <div className="hidden text-xs font-medium text-muted-foreground @2xl:mb-1 @2xl:block">{grp.group}</div>
                  {grp.kinds.map((k) => {
                    const price = SIZE_CATALOG.find((s) => s.id === COMPONENT_CATALOG[k].properties.find((p) => p.type === "size")?.default);
                    return (
                      <button
                        key={k}
                        type="button"
                        draggable={!locked}
                        disabled={locked}
                        aria-label={`Add ${names.nameOf(k)}`}
                        onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, k); e.dataTransfer.effectAllowed = "move"; }}
                        onClick={() => addNode(k)}
                        className="flex shrink-0 cursor-grab items-center gap-2 rounded-lg border border-border bg-card px-2 py-1.5 text-left transition-colors hover:border-[color:var(--lab-accent)]/60 hover:bg-muted active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)] @2xl:mb-1 @2xl:w-full"
                      >
                        <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm" style={{ backgroundColor: tint(colorOf(k), 14), color: colorOf(k) }}><KindGlyph kind={k} size={15} /></span>
                        <span className="flex-1 whitespace-nowrap text-xs font-medium leading-tight @2xl:whitespace-normal">{names.nameOf(k)}</span>
                        {price ? <span className="lab-mono hidden shrink-0 text-[11px] text-muted-foreground @2xl:inline">${price.pricePerHour}</span> : null}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          )) : null}

          {/* Canvas, with the settings drawer laid over its right edge (or bottom, on a phone). */}
          <div className={`flex min-w-0 flex-col overflow-hidden ${isFullscreen ? "h-full" : "@6xl:h-full"}`}>
            <div
              className={`relative overflow-hidden bg-[color:var(--lab-canvas)] transition-all @6xl:h-auto @6xl:min-h-0 @6xl:flex-1 ${isFullscreen ? "h-full min-h-0" : "h-[520px] @2xl:h-[580px]"}`}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}
              onDrop={onDrop}
            >
              <ReactFlow
                nodes={nodes}
                edges={shownEdges}
                nodeTypes={nodeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={connect}
                onConnectEnd={(_: MouseEvent | TouchEvent, state: FinalConnectionState) => {
                  if (!state.isValid && state.fromNode && state.toNode) explainFailedLink(state.fromNode.id, state.toNode.id);
                }}
                isValidConnection={isValidConnection}
                connectionMode={ConnectionMode.Loose}
                connectionRadius={40}
                nodesDraggable={!locked}
                nodesConnectable={!locked}
                onNodeClick={(_, n) => setSelected(n.id)}
                onNodeDoubleClick={(_, n) => { if (!locked) toggleDown(n.id); }}
                onEdgeDoubleClick={(_, e) => { if (!locked) setEdges((es) => es.filter((x) => x.id !== e.id)); }}
                onNodesDelete={(deleted) => {
                  if (deleted.some((n) => n.id === selected)) setSelected(null);
                  if (deleted.some((n) => n.id === drawerId)) setDrawerId(null);
                }}
                onPaneClick={() => { setSelected(null); setDrawerId(null); }}
                edgeTypes={edgeTypes}
                onNodeMouseEnter={(_, n) => setHover({ node: n.id })}
                onNodeMouseLeave={() => setHover(null)}
                onEdgeMouseEnter={(_, e) => setHover({ edge: e.id })}
                onEdgeMouseLeave={() => setHover(null)}
                deleteKeyCode={locked ? null : ["Backspace", "Delete"]}
                minZoom={0.35}
                maxZoom={1.5}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Cross} gap={18} size={6} color="var(--lab-grid)" className="!bg-transparent" />
                <Controls showInteractive={false} position="bottom-left" />
              </ReactFlow>
              {running && view ? (
                <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3" aria-live="polite" data-testid="run-animation">
                  <div className="w-full max-w-[380px] overflow-hidden rounded-lg border border-border bg-card text-foreground shadow-sm">
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2">
                      <span className="min-w-0 truncate text-xs font-semibold">{names.text(view.title)}</span>
                      <span className="lab-mono shrink-0 text-xs text-muted-foreground">{(runPhase ?? 0) + 1}/{report.phases.length}</span>
                    </div>
                    <div className="h-1 bg-muted">
                      <span key={`run-progress-${runPhase}`} className="lab-fill block h-full bg-[color:var(--lab-accent)]" style={{ ["--lab-phase-ms" as string]: `${PHASE_MS}ms` }} />
                    </div>
                  </div>
                </div>
              ) : null}
              {drawerNode && readOnly ? (
                <PartExplainer
                  anchor={anchor}
                  id={drawerNode.id}
                  kind={drawerNode.data.kind}
                  part={solution?.parts[drawerNode.id]}
                  cfg={controls.perNode[drawerNode.id] ?? {}}
                  tier={result.tiers.find((t) => t.id === drawerNode.id)}
                  checkLabels={checkLabels}
                  onClose={closeDrawer}
                />
              ) : drawerNode ? (
                <SettingsDrawer
                  anchor={anchor}
                  id={drawerNode.id}
                  kind={drawerNode.data.kind}
                  cfg={controls.perNode[drawerNode.id] ?? {}}
                  tier={result.tiers.find((t) => t.id === drawerNode.id)}
                  onChange={(key, value) => setProp(drawerNode.id, key, value)}
                  onToggleDown={() => toggleDown(drawerNode.id)}
                  armed={armed.has(drawerNode.id)}
                  onRemove={() => removeNode(drawerNode.id)}
                  onClose={closeDrawer}
                />
              ) : null}
            </div>
            {notice ? (
              <div role="status" className="border-t border-border bg-card px-3 py-1.5 text-xs font-medium text-[color:var(--lab-down-ink)]">
                {notice}
              </div>
            ) : null}
          </div>

          <RunPanel
            spec={spec}
            result={result}
            report={report}
            state={runState}
            running={runPhase}
            ran={ran}
            load={load}
            previewId={previewId}
            open={testsOpen}
            fullscreen={isFullscreen}
            columnFrom={isFullscreen ? "4xl" : testsColumnFrom}
            onLoad={(n) => setControls((c) => ({ ...c, load: n }))}
            onShow={setPreviewId}
            onBack={() => setPreviewId(null)}
            onToggle={() => showTests(!testsShown())}
            onOpenResults={() => setResultsOpen(true)}
          />
        </div>

        {readOnly && compare ? <CompareView compare={compare} onClose={() => onHideCompare?.()} /> : null}

        {resultsOpen && ran ? (
          <ResultsDialog
            spec={spec}
            result={result}
            report={report}
            onClose={() => setResultsOpen(false)}
            onInspect={(scenario) => setPreviewId(scenario)}
            onRunAgain={startRun}
          />
        ) : null}

      </div>
    </BoardCtx.Provider>
  );
}

export function HldBoard({
  spec,
  initialSnapshot,
  initialFullscreen = false,
  fullscreenActive,
  hideWhenInline = false,
  onExitFullscreen,
  onRunDone,
}: {
  spec: HldLabSpec;
  /** Optional saved board snapshot to restore when reopening a lab. */
  initialSnapshot?: unknown;
  initialFullscreen?: boolean;
  /** Optional controlled full-screen state used by the compact course launcher. */
  fullscreenActive?: boolean;
  /** Keep a launched course board mounted without putting the large board back in the article. */
  hideWhenInline?: boolean;
  /** Course launchers close the workspace when the learner exits full screen. */
  onExitFullscreen?: () => void;
  /** Called when a run of the learner's own board finishes. */
  onRunDone?: (score: RunScore) => void;
}) {
  const [generation, setGeneration] = useState(0);
  const [mode, setMode] = useState<"mine" | "solution">("mine");
  // The learner's own board, if they copied the solution onto it.
  const [seed, setSeed] = useState<Board | null>(null);
  const [draft, setDraft] = useState<HldEditorDraft | null>(() => {
    const parsed = parseHldSnapshot(initialSnapshot);
    return parsed ? { snapshot: parsed, ranKey: null, armed: [] } : null;
  });
  const [everRan, setEverRan] = useState(false);
  const [compare, setCompare] = useState<CompareResult | null>(null);
  const [uncontrolledFullscreen, setUncontrolledFullscreen] = useState(initialFullscreen);
  const isFullscreen = fullscreenActive ?? uncontrolledFullscreen;
  const mine = useRef<{ board: Board; load: number } | null>(null);
  const latestDraft = useRef<HldEditorDraft | null>(draft);
  const onSnapshot = useCallback((board: Board, load: number) => { mine.current = { board, load }; }, []);
  const onDraftChange = useCallback((next: HldEditorDraft) => { latestDraft.current = next; }, []);
  const commitDraft = useCallback(() => {
    if (latestDraft.current) setDraft(latestDraft.current);
  }, []);

  const mineSpec = useMemo(() => (seed ? { ...spec, startingBoard: seed } : spec), [spec, seed]);
  const solutionSpec = useMemo(() => (spec.solution ? { ...spec, startingBoard: spec.solution.board } : spec), [spec]);

  const exitFullscreen = useCallback(() => {
    commitDraft();
    if (fullscreenActive === undefined) setUncontrolledFullscreen(false);
    onExitFullscreen?.();
  }, [commitDraft, fullscreenActive, onExitFullscreen]);

  // Lock body scroll and listen for Escape key in full-screen modal mode
  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        exitFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen, exitFullscreen]);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen) exitFullscreen();
    else {
      commitDraft();
      setUncontrolledFullscreen(true);
    }
  }, [commitDraft, isFullscreen, exitFullscreen]);

  const boardContent = (
    <div
      role={isFullscreen ? "dialog" : undefined}
      aria-modal={isFullscreen ? true : undefined}
      aria-label={isFullscreen ? `${spec.title} lab workspace` : undefined}
      className={
        isFullscreen
          ? "fixed inset-0 z-[100] bg-background p-2 sm:p-4 overflow-y-auto custom-scrollbar"
          : hideWhenInline
            ? "hidden"
            : ""
      }
    >
      {isFullscreen ? (
        <div className="sticky top-0 z-[60] -mx-2 -mt-2 mb-3 flex items-center justify-between gap-3 border-b border-border bg-card px-3 py-2 sm:-mx-4 sm:-mt-4 sm:px-4" data-testid="fullscreen-bar">
          <p className="m-0 flex min-w-0 items-center gap-2 text-xs text-muted-foreground" data-testid="esc-hint">
            <kbd className="lab-mono rounded-sm border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">Esc</kbd>
            <span className="truncate">Exit full screen</span>
          </p>
          <button
            type="button"
            onClick={exitFullscreen}
            data-testid="exit-fullscreen"
            title="Exit full screen (Esc)"
            className="flex min-h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)]"
          >
            <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
            </svg>
            Exit full screen
          </button>
        </div>
      ) : null}
      <div className={isFullscreen ? "mx-auto w-full max-w-[1680px] pb-6" : ""}>
        {/* The learner's board stays mounted while the solution is open, so their work is never lost. */}
        <div hidden={mode === "solution"}>
          <ReactFlowProvider key={generation}>
            <Editor
              spec={mineSpec}
              initialDraft={draft}
              onReset={() => {
                latestDraft.current = null;
                setDraft(null);
                setSeed(null);
                setGeneration((g) => g + 1);
              }}
              onRun={() => setEverRan(true)}
              onRunDone={onRunDone}
              onSnapshot={onSnapshot}
              onDraftChange={onDraftChange}
              canOpenSolution={everRan}
              onOpenSolution={() => { setCompare(null); setMode("solution"); }}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
            />
          </ReactFlowProvider>
        </div>
        {mode === "solution" && spec.solution ? (
          <div>
            <ReactFlowProvider>
              <Editor
                spec={solutionSpec}
                solutionMode
                onReset={() => undefined}
                onBack={() => setMode("mine")}
                onCopy={() => {
                  latestDraft.current = null;
                  setDraft(null);
                  setSeed(spec.solution!.board);
                  setGeneration((g) => g + 1);
                  setMode("mine");
                }}
                onCompare={() => {
                  if (mine.current) setCompare(compareDesigns(spec, mine.current.board, runChallenge(spec, mine.current.board, mine.current.load)));
                }}
                compare={compare}
                onHideCompare={() => setCompare(null)}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
              />
            </ReactFlowProvider>
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <NamesProvider>
      {isFullscreen && typeof document !== "undefined"
        ? createPortal(boardContent, document.body)
        : boardContent}
    </NamesProvider>
  );
}
