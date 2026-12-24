"use client";

// The system design lab's tests: brief, scenarios, live numbers and verification
// checks. Where the panel sits (edge tab, bottom sheet, drawer, column) is the shared
// TestsDock, the same one the networking labs use. Every check shows its target
// before a run and its measurement plus an actionable explanation afterwards.

import type { ChallengeReport, CheckResult } from "./challenge";
import type { HldLabSpec } from "./types";
import type { ModelResult } from "./tiered-architecture";
import { CheckSlot, PHASE_MS, PhaseTimeline, TestsDock, TestsDockClose, okText, type TestsDockColumnFrom } from "../lab-ui";
import { useNames } from "./names-context";

export type RunState = "idle" | "running" | "done" | "stale";

export { PHASE_MS };

function Stat({ label, value, ok, hint }: { label: string; value: string; ok: boolean; hint: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-2.5 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`lab-mono mt-0.5 text-sm font-semibold leading-tight tabular-nums ${okText(ok)}`}>{value}</div>
      <div className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{hint}</div>
    </div>
  );
}

function ResultCheckRow({
  check, index, onInspect, text,
}: {
  check: CheckResult;
  index: number;
  onInspect?: () => void;
  text: (s: string) => string;
}) {
  if (check.pass) {
    return (
      <li
        className="flex items-center gap-3 px-1 py-2"
        data-check={check.id}
        data-status="pass"
      >
        <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[color:var(--lab-ok)]/15 text-[11px] font-bold text-[color:var(--lab-ok-ink)]">✓</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{text(check.label)}</span>
        <span className="lab-mono shrink-0 text-[11px] font-semibold text-[color:var(--lab-ok-ink)]">{text(check.measured)}</span>
        {onInspect ? (
          <button type="button" onClick={onInspect} className="shrink-0 text-[12px] font-medium text-muted-foreground hover:text-foreground">
            Replay
          </button>
        ) : null}
      </li>
    );
  }

  return (
    <li
      className="border-b border-border/70 py-4 first:pt-1 last:border-b-0 last:pb-1"
      data-check={check.id}
      data-status="fail"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className="lab-mono mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-bold text-muted-foreground">
            {index}
          </span>
          <h4 className="text-[14px] font-semibold leading-snug text-foreground">
            {text(check.label)}
            <span className="sr-only">: Fail</span>
          </h4>
        </div>
        {onInspect ? (
          <button type="button" onClick={onInspect} className="shrink-0 text-[12px] font-semibold text-[color:var(--lab-accent)] hover:underline">
            Show on board
          </button>
        ) : null}
      </div>

      <div className="mt-3 ml-9 grid grid-cols-2 overflow-hidden rounded-lg border border-border bg-[color:var(--lab-recessed)]/40">
        <div className="border-r border-border px-3 py-2">
          <div className="text-xs text-muted-foreground">Need</div>
          <div className="mt-0.5 text-[13px] font-medium leading-snug text-foreground">{text(check.target)}</div>
        </div>
        <div className="px-3 py-2">
          <div className="text-xs text-muted-foreground">Got</div>
          <div className={`lab-mono mt-0.5 text-[13px] font-semibold leading-snug ${okText(false)}`}>{text(check.measured)}</div>
        </div>
      </div>

      {check.reason ? (
        <p className="ml-9 mt-3 text-[13px] leading-relaxed text-muted-foreground">
          {text(check.reason)}
        </p>
      ) : null}
    </li>
  );
}

/** The fault-injection timeline: one connected segment per scenario, with a bar that fills while it plays. */
export function PhaseStrip({
  report, running, previewId, onPick, onBack,
}: {
  report: ChallengeReport;
  /** Index of the phase the run is playing now, or null. */
  running: number | null;
  previewId: string | null;
  onPick: (id: string) => void;
  onBack: () => void;
}) {
  const { text } = useNames();
  const shown = running !== null ? report.phases[running] : report.phases.find((p) => p.id === previewId);
  return (
    <div className="border-b-[1.5px] border-border bg-muted px-3 py-2" data-testid="phase-strip">
      <PhaseTimeline steps={report.phases.map((p) => ({ id: p.id, title: p.title }))} playing={running} activeId={shown?.id ?? null} onPick={onPick} text={text} />
      <p className="mt-1.5 min-h-[1.25rem] text-[12px] text-muted-foreground" aria-live="polite">
        {shown ? (
          <>
            <span className="font-semibold text-foreground">{text(shown.title)}.</span> {shown.applicable ? text(shown.story) : `This design has no ${text(shown.missing ?? "part")}, so there is nothing to lose.`}
            {running === null ? (
              <button type="button" onClick={onBack} className="ml-2 underline underline-offset-2 hover:text-foreground">Back to my design</button>
            ) : null}
          </>
        ) : (
          "Pick a step to see it on the board."
        )}
      </p>
    </div>
  );
}

/** A focused result surface that appears after the run finishes. */
export function ResultsDialog({
  report, onClose, onInspect, onRunAgain,
}: {
  /** Kept for call-site compatibility; checks already carry the measured values. */
  spec: HldLabSpec;
  /** Kept for call-site compatibility; checks already carry the measured values. */
  result: ModelResult;
  report: ChallengeReport;
  onClose: () => void;
  onInspect: (scenario: string) => void;
  onRunAgain: () => void;
}) {
  const { text } = useNames();
  const failed = report.checks.filter((check) => !check.pass);
  const passed = report.checks.filter((check) => check.pass);
  const remaining = report.total - report.passed;
  const passPct = report.total === 0 ? 0 : (report.passed / report.total) * 100;
  const inspect = (check: CheckResult) => {
    onInspect(check.scenario);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/50 p-3 lab-results-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="lab-results-title"
        className="lab-results-dialog relative flex max-h-[90vh] w-full max-w-[540px] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg"
      >
        <header className="relative shrink-0 border-b border-border px-5 py-4">
          <button type="button" onClick={onClose} className="absolute right-3 top-3 z-10 flex size-8 items-center justify-center rounded-md text-lg leading-none text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close results">×</button>

          <h2 id="lab-results-title" className="pr-8 text-lg font-semibold leading-tight text-foreground">
            {report.allPass
              ? "All checks passed"
              : `${remaining} ${remaining === 1 ? "check" : "checks"} failed`}
          </h2>

          <div className="mt-3" aria-label={`${report.passed} of ${report.total} checks passed`}>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium tabular-nums text-foreground">{report.passed} of {report.total} passed</span>
              <span className={report.allPass ? "font-medium text-[color:var(--lab-ok-ink)]" : "font-medium tabular-nums text-muted-foreground"}>
                {report.allPass ? "Passed" : `${remaining} remaining`}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-[width] ${report.allPass ? "bg-[color:var(--lab-ok)]" : "bg-[color:var(--lab-accent)]"}`}
                style={{ width: `${passPct}%` }}
              />
            </div>
          </div>
        </header>

        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {failed.length > 0 ? (
            <section aria-label="Checks to fix">
              <ol>
                {failed.map((check, index) => (
                  <ResultCheckRow
                    key={check.id}
                    check={check}
                    index={index + 1}
                    onInspect={check.scenario !== "steady" ? () => inspect(check) : undefined}
                    text={text}
                  />
                ))}
              </ol>
            </section>
          ) : null}

          {passed.length > 0 ? (
            <section aria-label="Passed checks" className={failed.length > 0 ? "mt-2 border-t border-border/70 pt-3" : undefined}>
              {failed.length > 0 ? (
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  Passing ({passed.length})
                </p>
              ) : null}
              <ul>
                {passed.map((check, index) => (
                  <ResultCheckRow
                    key={check.id}
                    check={check}
                    index={index + 1}
                    onInspect={check.scenario !== "steady" ? () => inspect(check) : undefined}
                    text={text}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <footer className="flex shrink-0 gap-2 border-t border-border px-5 py-3">
          <button type="button" onClick={() => { onClose(); onRunAgain(); }} className="flex-1 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-muted">
            Run again
          </button>
          <button type="button" onClick={onClose} className="flex-[1.3] rounded-lg bg-[color:var(--lab-accent)] px-4 py-2 text-sm font-semibold text-[color:var(--lab-on-accent)] hover:opacity-90">
            {report.allPass ? "Back to board" : "Fix on board"}
          </button>
        </footer>
      </section>
    </div>
  );
}

export type RunPanelColumnFrom = TestsDockColumnFrom;

// As a column the panel must not set the height of the row (its content is long): on a wide
// board the grid has a fixed height, and on a medium one the panel is sized by the canvas
// beside it (contain: size). Either way it scrolls inside.
const COLUMN_LOOK: Record<RunPanelColumnFrom, string> = {
  "6xl": "@6xl:h-full @6xl:bg-muted/45",
  "4xl": "@4xl:[contain:size] @4xl:bg-muted/45 @6xl:h-full",
};

export function RunPanel({
  spec, result, report, state, running, ran, load, previewId, open, fullscreen = false, columnFrom = "6xl", onLoad, onShow, onBack, onToggle, onOpenResults,
}: {
  spec: HldLabSpec;
  /** The design as it stands, at the offered load. */
  result: ModelResult;
  report: ChallengeReport;
  state: RunState;
  running: number | null;
  /** True once a run has finished for the current design. */
  ran: boolean;
  load: number;
  /** A completed scenario currently projected onto the board. */
  previewId: string | null;
  /** true: shown. false: closed to a tab on the edge. null: not chosen yet, so a wide board shows it and a narrower one shows the tab. */
  open: boolean | null;
  /** Full screen has no rail and never opens by itself: closed is always the edge tab. */
  fullscreen?: boolean;
  columnFrom?: RunPanelColumnFrom;
  onLoad: (n: number) => void;
  onShow: (scenario: string) => void;
  onBack: () => void;
  onToggle: () => void;
  onOpenResults: () => void;
}) {
  const { text } = useNames();
  const targets = spec.levels[0]?.targets ?? {};
  const fixedLoad = Boolean(spec.challenge);
  const phaseIndex = new Map(report.phases.map((p, i) => [p.id, i]));
  const revealedFor = (c: CheckResult) => {
    if (ran) return true;
    if (running === null) return false;
    return (phaseIndex.get(c.scenario) ?? 0) <= running;
  };
  const functional = report.checks.filter((c) => c.kind === "functional");
  const nonFunctional = report.checks.filter((c) => c.kind === "non-functional");
  const activePhase = running !== null
    ? report.phases[running]
    : previewId
      ? report.phases.find((phase) => phase.id === previewId) ?? null
      : null;

  const verdict =
    state === "done"
      ? report.allPass
        ? `${report.total} of ${report.total} checks passed`
        : `${report.passed} of ${report.total} checks passed`
      : state === "stale"
        ? "Design changed. Run again to verify."
        : state === "running"
          ? `Scenario ${(running ?? 0) + 1} of ${report.phases.length}`
          : `${report.total} checks ready`;

  return (
    <TestsDock
      // Full screen has no rail and never opens by itself: closed is always the edge tab.
      open={fullscreen ? open === true : open}
      columnFrom={columnFrom}
      closedAs={fullscreen ? "tab" : "rail"}
      badge={ran ? `${report.passed}/${report.total}` : String(report.total)}
      tone={ran ? (report.allPass ? "pass" : "fail") : "idle"}
      onOpen={onToggle}
      className={COLUMN_LOOK[columnFrom]}
      testId="run-panel"
    >
      <div className="sticky top-0 z-10 border-b border-border bg-card px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Tests</h3>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenResults}
              disabled={!ran}
              className={`lab-mono rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums disabled:cursor-default ${state === "done" ? (report.allPass ? "border-[color:var(--lab-ok)]/40 bg-[color:var(--lab-ok)]/10 text-[color:var(--lab-ok-ink)]" : "border-[color:var(--lab-down)]/40 bg-[color:var(--lab-down-fill)]/40 text-[color:var(--lab-down-ink)]") : "border-border bg-muted text-muted-foreground"}`}
              title={ran ? "Open results" : undefined}
            >
              {state === "done" ? `${report.passed}/${report.total}` : `${report.total}`}
            </button>
            <TestsDockClose onClose={onToggle} />
          </div>
        </div>
        <p
          className={`mt-1 text-xs tabular-nums ${state === "done" ? okText(report.allPass) : "text-muted-foreground"}`}
          aria-live="polite"
          data-testid="verdict"
        >
          {verdict}
        </p>
      </div>

      <div className="space-y-4 p-3.5">
        <section aria-labelledby="lab-brief-heading">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h4 id="lab-brief-heading" className="text-xs font-semibold text-foreground">Brief</h4>
            {fixedLoad ? <span className="lab-mono text-xs font-medium text-muted-foreground">{load.toLocaleString()} req/s</span> : null}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">{text(spec.scenario)}</p>
        </section>

        <section aria-labelledby="lab-scenarios-heading">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h4 id="lab-scenarios-heading" className="text-xs font-semibold text-foreground">Scenarios</h4>
            {previewId && running === null ? (
              <button type="button" onClick={onBack} className="text-xs font-medium text-[color:var(--lab-accent)] hover:underline">Back to design</button>
            ) : null}
          </div>
          <ol className="space-y-1.5" data-testid="phase-timeline">
            {report.phases.map((phase, index) => {
              const active = activePhase?.id === phase.id;
              const phaseChecks = report.checks.filter((check) => check.scenario === phase.id);
              const phasePassed = phaseChecks.filter((check) => check.pass).length;
              return (
                <li key={phase.id}>
                  <button
                    type="button"
                    disabled={!ran || running !== null}
                    onClick={() => onShow(phase.id)}
                    aria-current={active ? "step" : undefined}
                    className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--brand-yellow,#ffc933)] disabled:cursor-default ${active ? "border-[color:var(--lab-accent)] bg-[color:var(--lab-accent)]/10" : "border-border bg-card hover:bg-muted"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={`lab-mono flex size-5 shrink-0 items-center justify-center rounded-sm text-[11px] font-semibold ${active ? "bg-[color:var(--lab-accent)] text-[color:var(--lab-on-accent)]" : "bg-muted text-muted-foreground"}`}>{index + 1}</span>
                        <span className="truncate text-xs font-medium text-foreground">{text(phase.title)}</span>
                      </span>
                      <span className="lab-mono shrink-0 text-xs text-muted-foreground">{ran ? `${phasePassed}/${phaseChecks.length}` : phaseChecks.length}</span>
                    </span>
                    {active ? <span className="mt-1.5 block pl-7 text-xs leading-snug text-muted-foreground">{phase.applicable ? text(phase.story) : `No ${text(phase.missing ?? "part")} on board.`}</span> : null}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-labelledby="lab-metrics-heading">
          <h4 id="lab-metrics-heading" className="mb-1.5 text-xs font-semibold text-foreground">Metrics</h4>
        {fixedLoad ? (
          null
        ) : (
          <>
            <label className="flex items-center justify-between text-xs text-muted-foreground" htmlFor="lab-load">
              <span>Load</span>
              <span className="lab-mono font-semibold tabular-nums text-foreground">{load.toLocaleString()} req/s</span>
            </label>
            <input id="lab-load" type="range" min={500} max={12000} step={500} value={load}
              onChange={(e) => onLoad(Number(e.target.value))} className="mb-3 w-full accent-[color:var(--lab-accent)]" />
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Capacity" value={`${result.capacityCeiling.toLocaleString()}/s`} ok={result.pass.rps} hint={targets.rps ? `Need ${targets.rps.toLocaleString()}/s` : "No target"} />
          <Stat label="p99 latency" value={`${result.p99Ms} ms`} ok={result.pass.p99} hint={targets.p99Ms ? `Under ${targets.p99Ms} ms` : "No target"} />
          <Stat label="Availability" value={`${(result.availability * 100).toFixed(2)}%`} ok={result.pass.availability} hint={targets.availability ? `Need ${(targets.availability * 100).toFixed(1)}%` : "No target"} />
          <Stat label="Cost" value={`$${result.costPerHour.toFixed(2)}/h`} ok={result.pass.budget} hint={targets.budgetPerHour ? `Under $${targets.budgetPerHour}/h` : "No target"} />
        </div>
        {result.failure ? <p className="mt-2 text-xs font-semibold text-[color:var(--lab-down-ink)]">{text(result.failure)}</p> : null}
        {result.dropped > 0.5 || result.blocked > 0.5 || result.backlog > 0.5 ? (
          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            {result.dropped > 0.5 ? <li>Dropped {Math.round(result.dropped).toLocaleString()}/s</li> : null}
            {result.blocked > 0.5 ? <li>Blocked {Math.round(result.blocked).toLocaleString()}/s</li> : null}
            {result.backlog > 0.5 ? <li>Queue backlog {Math.round(result.backlog).toLocaleString()}/s</li> : null}
          </ul>
        ) : null}
        </section>

        <section aria-labelledby="lab-checks-heading">
          <h4 id="lab-checks-heading" className="mb-2 text-xs font-semibold text-foreground">Checks</h4>
          <div className="space-y-3">
          {[["Functional", functional], ["Non-functional", nonFunctional]].map(([title, list]) =>
            (list as CheckResult[]).length === 0 ? null : (
              <section key={title as string} aria-label={`${title} checks`}>
                <h5 className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                  {title as string} <span className="lab-mono tabular-nums">{(list as CheckResult[]).filter((c) => revealedFor(c) && c.pass).length}/{(list as CheckResult[]).length}</span>
                </h5>
                <ul className="space-y-2">
                  {(list as CheckResult[]).map((c) => (
                    <CheckSlot key={c.id} check={c} revealed={revealedFor(c)} onShow={c.scenario !== "steady" ? () => onShow(c.scenario) : undefined} text={text} />
                  ))}
                </ul>
              </section>
            ),
          )}
          </div>
        </section>
        </div>
    </TestsDock>
  );
}
