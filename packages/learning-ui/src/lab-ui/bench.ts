// Tokens for the lab "bench" look, shared by every surface that draws a lab part
// (the web reader, the desktop reader, the component gallery). Presentational only:
// no data fetching, no app state. The tokens are CSS variables on `.lab-board`, so
// light and dark both work and follow the site's theme switch with no reload.

/** The part roles the glyphs and colours know. Mirrors the lab catalog's roles. */
export type LabRole =
  | "client" | "dns" | "cdn" | "firewall" | "limiter" | "balancer" | "gateway" | "compute" | "function"
  | "worker" | "cache" | "database" | "nosql" | "search" | "queue" | "stream" | "storage";

/** Six colour families instead of seventeen colours: a link's colour says which kind of part it leaves. */
export type LabFamily = "ingress" | "routing" | "compute" | "cache" | "data" | "bus";

export const ROLE_FAMILY: Record<LabRole, LabFamily> = {
  client: "ingress", dns: "ingress", cdn: "ingress", firewall: "ingress",
  limiter: "routing", balancer: "routing", gateway: "routing",
  compute: "compute", function: "compute", worker: "compute",
  cache: "cache",
  database: "data", nosql: "data", search: "data", storage: "data",
  queue: "bus", stream: "bus",
};

export const FAMILY_LABEL: Record<LabFamily, string> = {
  ingress: "Entry points", routing: "Traffic routing", compute: "Servers", cache: "Cache", data: "Storage", bus: "Queues",
};
export const LAB_FAMILIES: LabFamily[] = ["ingress", "routing", "compute", "cache", "data", "bus"];

export const familyColor = (f: LabFamily) => `var(--lab-${f})`;
export const roleColor = (role: LabRole) => familyColor(ROLE_FAMILY[role]);
/** A tint of a colour (for chips and borders) that works with CSS variables. */
export const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

export const DOWN_COLOR = "var(--lab-down)";

/** How busy a part is, in words as well as colour, so colour is never the only signal. */
export interface LoadState {
  key: "ok" | "warm" | "hot";
  tag: string;
  hint: string;
  fill: string;
  ink: string;
}
export function loadState(u: number): LoadState {
  if (u < 0.7) return { key: "ok", tag: "", hint: "", fill: "var(--lab-ok)", ink: "var(--lab-ok-ink)" };
  if (u < 0.9) {
    return { key: "warm", tag: "GETTING BUSY", hint: "Getting busy: waiting time is starting to climb (past the utilisation knee, about 70%).", fill: "var(--lab-warm)", ink: "var(--lab-warm-ink)" };
  }
  return { key: "hot", tag: "NEARLY FULL", hint: "Nearly full (saturated): requests are queueing up and waiting.", fill: "var(--lab-hot)", ink: "var(--lab-hot-ink)" };
}
export const okText = (ok: boolean) => (ok ? "text-[color:var(--lab-ok-ink)]" : "text-[color:var(--lab-down-ink)]");

/** Design tokens for `.lab-board`: aligned with Edorax Cobalt on Paper (light) and Ink (dark). */
export const BOARD_CSS = `
.lab-board {
  --lab-canvas: #f6f7fb; --lab-module: #ffffff; --lab-recessed: #eef0f9; --lab-inspector: #ffffff; --lab-inspector-2: #f1f3fb;
  --lab-ink: #0a0f2c; --lab-ink2: #46507a; --lab-grid: #dce0f2; --lab-accent: #2434e0; --lab-on-accent: #ffffff; --lab-edge-shadow: rgba(10,15,44,0.08);
  --lab-ingress: #2434e0; --lab-routing: #6d28d9; --lab-compute: #0369a1; --lab-cache: #b45309; --lab-data: #0b6b45; --lab-bus: #0e7490;
  --lab-ok: #0b6b45; --lab-ok-ink: #0b6b45; --lab-warm: #b45309; --lab-warm-ink: #92400e; --lab-hot: #c2410c; --lab-hot-ink: #9a3412;
  --lab-down: #dc2626; --lab-down-ink: #b91c1c; --lab-down-fill: #fee2e2;
  --background: var(--lab-module); --foreground: var(--lab-ink); --card: var(--lab-module); --card-foreground: var(--lab-ink);
  --muted: var(--lab-recessed); --muted-foreground: var(--lab-ink2); --border: var(--lab-grid);
  font-family: var(--font-dm-sans), var(--font-sans), system-ui, sans-serif;
  color: var(--lab-ink);
}
.dark .lab-board {
  --lab-canvas: #0a0f2c; --lab-module: #111836; --lab-recessed: #172046; --lab-inspector: #111836; --lab-inspector-2: #151c44;
  --lab-ink: #f6f7fb; --lab-ink2: #aab3de; --lab-grid: #26305f; --lab-accent: #7a8bff; --lab-on-accent: #0a0f2c; --lab-edge-shadow: rgba(0,0,0,0.45);
  --lab-ingress: #818cf8; --lab-routing: #a78bfa; --lab-compute: #38bdf8; --lab-cache: #fbbf24; --lab-data: #3ddc97; --lab-bus: #2dd4bf;
  --lab-ok: #3ddc97; --lab-ok-ink: #3ddc97; --lab-warm: #fbbf24; --lab-warm-ink: #fbbf24; --lab-hot: #fb923c; --lab-hot-ink: #fb923c;
  --lab-down: #ef4444; --lab-down-ink: #f87171; --lab-down-fill: #450a0a;
}
.lab-display { font-family: var(--font-dm-sans), var(--font-sans), system-ui, sans-serif; }
.lab-mono { font-family: var(--font-jetbrains-mono), ui-monospace, monospace; font-variant-numeric: tabular-nums; }
.lab-hatch { background-image: repeating-linear-gradient(45deg, var(--lab-down) 0 4px, transparent 4px 9px); }
@keyframes lab-edge-flow { from { stroke-dashoffset: 26; } to { stroke-dashoffset: 0; } }
@keyframes lab-shake { 0%,100% { transform: translateX(0); } 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
@keyframes lab-fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes lab-results-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes lab-dialog-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
.lab-edge-live { animation: lab-edge-flow 0.9s linear infinite; }
.lab-shake { animation: lab-shake 0.18s ease-in-out 2; }
.lab-fill { transform-origin: left; animation: lab-fill var(--lab-phase-ms, 2600ms) linear forwards; }
.lab-results-backdrop { animation: lab-results-in 0.16s ease-out both; }
.lab-results-dialog { animation: lab-dialog-in 0.2s ease-out both; }
@media (prefers-reduced-motion: reduce) {
  .lab-edge-live, .lab-shake, .lab-fill, .lab-results-backdrop, .lab-results-dialog { animation: none; }
  .lab-fill { transform: scaleX(1); }
  .lab-packet { display: none; }
}
.dark .lab-board .react-flow__controls { box-shadow: none; }
.lab-board .react-flow__controls-button { background: var(--lab-module); color: var(--lab-ink); border-bottom-color: var(--lab-grid); }
.lab-board .react-flow__controls-button:hover { background: var(--lab-recessed); }
.lab-board .react-flow__controls-button svg { fill: currentColor; }
`;
