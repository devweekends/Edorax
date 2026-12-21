"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CircleAlert, ExternalLink, Lightbulb, LoaderCircle, PartyPopper, SquareTerminal } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import type { BrowserLab, BrowserLabStep } from "@/lib/browser-lab/types";
import { cn } from "@/lib/utils";
import { Rich } from "./rich";

// A shell lab the learner runs in THEIR OWN GitHub Codespace, on their own repository and their own
// free hours. Edorax does not create, embed or stop the Codespace and never holds a GitHub token.
// This page shows the steps, ticks them as the lab helper in the Codespace reports them (the report
// is saved as the learner's progress, which this page polls), and shows the grade GitHub Actions
// gave their submission.

type Grade =
  | { state: "none"; message: string }
  | { state: "pending"; runUrl: string }
  | { state: "passed"; runUrl: string; commit: string }
  | { state: "failed"; runUrl: string; commit: string }
  | { state: "changed"; files: string[] };

const POLL_MS = 6000;
const GRADE_POLL_MS = 10_000;
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const focusRing = "outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-yellow";
const code = "rounded bg-secondary px-1.5 py-0.5 font-mono text-sm";

function repoKey(slug: string) {
  return `edorax:codespace-repo:${slug}`;
}

function Quiz({ step, done, onRight }: { step: BrowserLabStep; done: boolean; onRight: () => void }) {
  const quiz = step.quiz!;
  const [picked, setPicked] = useState<number | null>(done ? quiz.answer : null);
  const right = picked === quiz.answer;
  return (
    <div className="space-y-3">
      <p className="text-base">
        <Rich text={quiz.question} />
      </p>
      {quiz.show && <pre className="max-h-64 overflow-auto rounded-md bg-[#0f1115] p-3 font-mono text-sm text-[#e6e6e6]">{quiz.show}</pre>}
      <div className="space-y-2">
        {quiz.options.map((option, index) => (
          <button
            key={index}
            type="button"
            disabled={right}
            onClick={() => {
              setPicked(index);
              if (index === quiz.answer) onRight();
            }}
            className={cn(
              "block w-full rounded-md border border-border px-3 py-2 text-left text-base",
              focusRing,
              picked === index && (index === quiz.answer ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950" : "border-red-500 bg-red-50 dark:bg-red-950"),
            )}
          >
            <Rich text={option} />
          </button>
        ))}
      </div>
      {picked !== null && (
        <p className="text-base" role="status">
          {right ? <Rich text={quiz.why} /> : "Not this one. Read the step again and pick another answer."}
        </p>
      )}
    </div>
  );
}

function GradePanel({ slug, repo }: { slug: string; repo: string }) {
  const [grade, setGrade] = useState<Grade | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The panel is keyed by the repository, so a new name starts empty. This also drops a late answer
  // that belongs to an earlier request, so a slow reply can never overwrite a newer one.
  const latest = useRef(0);
  const ask = useCallback(async () => {
    const mine = ++latest.current;
    setBusy(true);
    setError("");
    try {
      const answer = await apiFetch<Grade>(`/api/v1/shell-labs/codespaces/labs/${encodeURIComponent(slug)}/grade?repo=${encodeURIComponent(repo)}`);
      if (mine === latest.current) setGrade(answer);
    } catch (problem) {
      if (mine === latest.current) setError(problem instanceof Error ? problem.message : "Edorax could not read the grade just now.");
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }, [slug, repo]);

  useEffect(() => {
    const counter = latest;
    return () => {
      counter.current += 1; // a reply that arrives after this panel is gone, or after the name changed, is ignored
    };
  }, []);

  // While GitHub is still grading, look again by itself.
  useEffect(() => {
    if (grade?.state !== "pending") return;
    const timer = setInterval(() => void ask(), GRADE_POLL_MS);
    return () => clearInterval(timer);
  }, [grade, ask]);

  return (
    <div className="space-y-3 border-t border-white/10 pt-4">
      <p className="text-base font-bold">Final grade</p>
      <p className="text-sm text-white/70">
        When every step here is ticked, run <code className={cn(code, "bg-white/10")}>lab submit</code> in the Codespace. GitHub Actions rebuilds the lab, replays your changes and grades them. Then check it here.
      </p>
      <Button size="sm" onClick={() => void ask()} disabled={!REPO.test(repo) || busy}>
        {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
        Check my grade
      </Button>
      <p className="text-xs text-white/50">
        This shows the GitHub Actions result of the repository named above. It is not yet tied to your Edorax account, so it does not change your progress or award anything.
      </p>
      {error && (
        <p className="text-sm text-[#ff8a80]" role="alert">
          {error}
        </p>
      )}
      {grade?.state === "none" && <p className="text-sm text-white/80">{grade.message}</p>}
      {grade?.state === "pending" && (
        <p className="flex items-center gap-2 text-sm" role="status">
          <LoaderCircle className="size-4 animate-spin text-brand-yellow" aria-hidden /> GitHub is grading it.{" "}
          <a className="underline" href={grade.runUrl} target="_blank" rel="noreferrer">
            Watch the run
          </a>
        </p>
      )}
      {grade?.state === "passed" && (
        <p className="flex items-start gap-2 text-base font-bold text-emerald-300" role="status">
          <Check className="mt-1 size-4 shrink-0" aria-hidden />
          <span>
            Graded: pass.{" "}
            <a className="font-normal underline" href={grade.runUrl} target="_blank" rel="noreferrer">
              See the run
            </a>
          </span>
        </p>
      )}
      {grade?.state === "failed" && (
        <p className="flex items-start gap-2 text-sm text-[#ff8a80]" role="status">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Not yet. The run lists which steps still fail.{" "}
            <a className="underline" href={grade.runUrl} target="_blank" rel="noreferrer">
              See the run
            </a>
            , fix them in the Codespace, then run <code className={cn(code, "bg-white/10")}>lab submit</code> again.
          </span>
        </p>
      )}
      {grade?.state === "changed" && (
        <p className="text-sm text-[#ff8a80]" role="alert">
          These grading files in your repository are not the template&apos;s, so the result cannot count: {grade.files.join(", ")}. Restore them from the template and submit again.
        </p>
      )}
    </div>
  );
}

export function CodespaceShellLab({ lab, template, initialDone }: { lab: BrowserLab; template: { repo: string; url: string }; initialDone: string[] }) {
  const [done, setDone] = useState<string[]>(initialDone);
  const [active, setActive] = useState(() => Math.max(0, lab.steps.findIndex((step) => !initialDone.includes(step.id))));
  const [shownHints, setShownHints] = useState<Record<string, number>>({});
  const [repo, setRepo] = useState("");
  const doneRef = useRef(done);

  useEffect(() => {
    doneRef.current = done;
  }, [done]);

  useEffect(() => {
    // The repository the learner named last time, remembered in this browser only.
    try {
      const saved = localStorage.getItem(repoKey(lab.slug));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restores a saved value from localStorage after mount
      if (saved && REPO.test(saved)) setRepo(saved);
    } catch {
      /* Optional. */
    }
  }, [lab.slug]);

  // The Codespace reports passed steps to Edorax; this page reads them back every few seconds.
  useEffect(() => {
    const tick = async () => {
      if (document.hidden) return;
      try {
        const { progress } = await apiFetch<{ progress: Record<string, string[]> }>("/api/v1/shell-labs/progress");
        const steps = progress[lab.slug] ?? [];
        if (steps.some((id) => !doneRef.current.includes(id))) setDone((current) => [...new Set([...current, ...steps])]);
      } catch {
        /* A missed poll is fine: the next one catches up. */
      }
    };
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => clearInterval(timer);
  }, [lab.slug]);

  const step = lab.steps[active] ?? lab.steps[0];
  const stepDone = done.includes(step.id);
  const allDone = lab.steps.every((item) => done.includes(item.id));
  const count = done.filter((id) => lab.steps.some((item) => item.id === id)).length;
  const repoOk = REPO.test(repo);

  /** The quiz step is answered here, so it is saved here (the Codespace cannot report it). */
  const saveQuiz = (stepId: string) => {
    if (doneRef.current.includes(stepId)) return;
    const next = [...doneRef.current, stepId];
    setDone(next);
    void apiFetch(`/api/v1/shell-labs/progress/${lab.slug}`, { method: "PUT", json: { steps: next } }).catch(() => undefined);
  };

  const input = "w-full rounded-md border border-white/20 bg-white/5 px-3 py-2 font-mono text-sm text-white placeholder:text-white/40";

  return (
    <section aria-label={`${lab.title}, Codespace lab`} className="mt-6 flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm lg:min-h-[34rem]">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border px-4 py-2.5 sm:px-5">
        <span className="shrink-0 text-sm font-bold">
          {count} of {lab.steps.length} steps
        </span>
        <div className="h-2 min-w-16 max-w-64 flex-1 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label="Lab progress" aria-valuemin={0} aria-valuemax={lab.steps.length} aria-valuenow={count}>
          <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${(Math.min(count, lab.steps.length) / lab.steps.length) * 100}%` }} />
        </div>
        <span className="text-sm text-muted-foreground">Runs in your own GitHub Codespace</span>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="space-y-4 overflow-y-auto p-4 sm:p-5 lg:max-h-[calc(100dvh-9rem)]">
          <nav aria-label="Steps" className="flex flex-wrap gap-1.5">
            {lab.steps.map((item, index) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActive(index)}
                aria-current={index === active ? "step" : undefined}
                aria-label={`Step ${index + 1}${done.includes(item.id) ? ", done" : ""}`}
                className={cn("grid size-8 place-items-center rounded-full border text-sm font-bold", focusRing, done.includes(item.id) ? "border-emerald-600 bg-emerald-600 text-white" : index === active ? "border-primary bg-primary text-primary-foreground" : "border-border")}
              >
                {done.includes(item.id) ? <Check className="size-4" aria-hidden /> : index + 1}
              </button>
            ))}
          </nav>

          <div>
            <p className="text-sm font-bold uppercase tracking-[0.12em] text-primary">
              Step {active + 1} of {lab.steps.length}
            </p>
            <h2 className="mt-1 text-2xl tracking-[-0.02em]">{step.goal}</h2>
          </div>
          <div className="space-y-3 text-base">
            {step.body
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line, index) => (
                <p key={index}>
                  <Rich text={line} />
                </p>
              ))}
          </div>

          {step.quiz ? (
            <Quiz key={step.id} step={step} done={stepDone} onRight={() => saveQuiz(step.id)} />
          ) : (
            step.checks &&
            step.checks.length > 0 && (
              <div className="rounded-lg border border-border p-3">
                <p className="text-sm font-bold uppercase tracking-[0.1em]">Done when</p>
                <ul className="mt-2 space-y-1.5">
                  {step.checks.map((check) => (
                    <li key={check.id} className="flex gap-2 text-base">
                      <Check aria-hidden className={cn("mt-1 size-4 shrink-0", stepDone ? "text-emerald-600" : "text-muted-foreground/40")} />
                      <Rich text={check.label} />
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-sm text-muted-foreground">
                  Run <code className={code}>lab check</code> in the Codespace to see what is missing.
                </p>
              </div>
            )
          )}

          {step.hints.length > 0 && (
            <div className="space-y-2">
              {(shownHints[step.id] ?? 0) < step.hints.length && (
                <Button variant="outline" size="sm" onClick={() => setShownHints((current) => ({ ...current, [step.id]: (current[step.id] ?? 0) + 1 }))}>
                  <Lightbulb className="size-4" aria-hidden />
                  {(shownHints[step.id] ?? 0) === 0 ? "Show a hint" : "Show another hint"}
                </Button>
              )}
              {step.hints.slice(0, shownHints[step.id] ?? 0).map((hint, index) => (
                <p key={index} className="flex gap-2.5 rounded-md bg-brand-yellow/15 p-3 text-base">
                  <Lightbulb className="mt-1 size-4 shrink-0" aria-hidden />
                  <span>
                    <strong>Hint {index + 1}. </strong>
                    <Rich text={hint} />
                  </span>
                </p>
              ))}
            </div>
          )}

          {stepDone && (
            <div className="space-y-2 rounded-lg border border-emerald-600/50 bg-emerald-50 p-4 dark:bg-emerald-950" role="status">
              <p className="flex items-start gap-2 text-base font-bold">
                <Check className="mt-1 size-4 shrink-0 text-emerald-600" aria-hidden />
                <span>
                  <Rich text={step.win ?? "Step done."} />
                </span>
              </p>
              {step.after && (
                <p className="text-base">
                  <Rich text={step.after} />
                </p>
              )}
              {active + 1 < lab.steps.length && (
                <Button onClick={() => setActive(active + 1)}>
                  Next step
                  <ArrowRight className="size-4" aria-hidden />
                </Button>
              )}
            </div>
          )}
          {allDone && (
            <p className="flex items-center gap-2 text-base font-bold">
              <PartyPopper className="size-5" aria-hidden /> Every step is ticked. Run <code className={code}>lab submit</code> for the final grade.
            </p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-5 border-t border-border bg-[#0f1115] p-4 text-white sm:p-5 lg:border-l lg:border-t-0">
          <div className="flex items-center gap-2">
            <SquareTerminal className="size-5 text-white/70" aria-hidden />
            <h3 className="text-lg font-bold">Your Codespace</h3>
          </div>
          <p className="text-sm text-white/70">
            GitHub gives every account some free Codespaces hours each month. The lab runs there, on your own account, so you install nothing. Stop the Codespace when you finish.
          </p>

          <ol className="space-y-4 text-base">
            <li className="space-y-2">
              <p>
                <strong>1. Make your lab repository.</strong> It is a copy of the lab&apos;s template. Name it anything and choose <strong>Public</strong>, so Edorax can read your grade. It holds no answers.
              </p>
              <a
                href={`${template.url}/generate`}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "border-white/30 text-white hover:bg-white/10 hover:text-white")}
              >
                Use this template <ExternalLink className="size-4" aria-hidden />
              </a>
            </li>
            <li className="space-y-2">
              <label htmlFor="codespace-repo" className="block">
                <strong>2. Open it in Codespaces.</strong> Type your repository as <span className="font-mono text-sm">owner/name</span>.
              </label>
              <input
                id="codespace-repo"
                value={repo}
                onChange={(event) => {
                  const value = event.target.value.trim();
                  setRepo(value);
                  try {
                    if (REPO.test(value)) localStorage.setItem(repoKey(lab.slug), value);
                  } catch {
                    /* Optional. */
                  }
                }}
                placeholder="your-name/my-linux-package-lab"
                autoComplete="off"
                spellCheck={false}
                className={input}
              />
              {repoOk ? (
                <a href={`https://codespaces.new/${repo}?quickstart=1`} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm" })}>
                  Open in Codespaces <ExternalLink className="size-4" aria-hidden />
                </a>
              ) : (
                <Button size="sm" disabled>
                  Open in Codespaces
                </Button>
              )}
              <p className="text-sm text-white/60">The lab machine starts by itself. The first start takes a minute or two.</p>
            </li>
            <li className="space-y-1.5">
              <p>
                <strong>3. Connect it once.</strong> In the Codespace terminal run <code className={cn(code, "bg-white/10")}>lab connect</code>. It gives you a link, you press Connect there, and paste the code back. After that, steps tick here by themselves.
              </p>
            </li>
            <li className="space-y-1.5">
              <p>
                <strong>4. Do the lab.</strong> <code className={cn(code, "bg-white/10")}>lab shell</code> opens the lab machine as root. <code className={cn(code, "bg-white/10")}>lab check</code> shows what is still missing.
              </p>
            </li>
          </ol>

          <GradePanel key={repo} slug={lab.slug} repo={repo} />
        </div>
      </div>
    </section>
  );
}
