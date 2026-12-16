"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { adminSelectClassName } from "@/components/admin/admin-ui";
import { fmtScore } from "@/components/admin/ai-quality/format";
import {
  AI_QUALITY_LIMITS,
  EVALUATION_FLAG_LABELS,
  EVALUATOR_KINDS,
  EVALUATOR_LABELS,
  GROUNDEDNESS_LABELS,
  HUMAN_REVIEW_FLAGS,
  type EvaluationView,
  type EvaluatorKind,
  type HumanReviewFlag,
} from "@/shared/api/ai-quality";

const ACCURACY_OPTIONS = [
  { value: "5", label: "5 · Verified correct" },
  { value: "4", label: "4 · Mostly correct" },
  { value: "3", label: "3 · Mixed" },
  { value: "2", label: "2 · Mostly wrong" },
  { value: "1", label: "1 · Wrong" },
];
const SCORE_OPTIONS = [5, 4, 3, 2, 1].map((value) => ({ value: String(value), label: `${value} / 5` }));

const BLURB: Record<EvaluatorKind, string> = {
  RULE: "Structural checks that ran when the answer was given. They look for problems and cannot confirm quality.",
  AI: "A separate model's judgement against the chapter text. It is a consistency check, not proof that the answer is correct.",
  HUMAN: "A person's review. Only this can carry an accuracy score.",
};

function message(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

/** The three kinds of evaluation for one answer, with the AI run and the human review form. Updates stay on this page. */
export function InteractionReview({
  questionId,
  initial,
  canEvaluate,
}: {
  questionId: string;
  initial: EvaluationView[];
  /** False once the text was removed or was never stored: there is nothing left to evaluate or judge. */
  canEvaluate: boolean;
}) {
  const [evaluations, setEvaluations] = useState<Partial<Record<EvaluatorKind, EvaluationView>>>(() =>
    Object.fromEntries(initial.map((evaluation) => [evaluation.evaluator, evaluation]))
  );
  const [running, setRunning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const human = evaluations.HUMAN;
  const [accuracy, setAccuracy] = useState(human?.accuracy ? String(human.accuracy) : "");
  const [relevance, setRelevance] = useState(human?.relevance ? String(human.relevance) : "");
  const [completeness, setCompleteness] = useState(human?.completeness ? String(human.completeness) : "");
  const [clarity, setClarity] = useState(human?.clarity ? String(human.clarity) : "");
  const [flags, setFlags] = useState<HumanReviewFlag[]>(() => (human?.flags ?? []).filter((flag): flag is HumanReviewFlag => (HUMAN_REVIEW_FLAGS as readonly string[]).includes(flag)));
  const [note, setNote] = useState(human?.rationale.note ?? "");
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  async function runAi() {
    setRunning(true);
    setAiError(null);
    try {
      const next = await apiFetch<EvaluationView>(`/api/v1/admin/ai-quality/interactions/${questionId}/evaluate`, { method: "POST" });
      setEvaluations((current) => ({ ...current, AI: next }));
    } catch (error) {
      setAiError(message(error));
    } finally {
      setRunning(false);
    }
  }

  async function save() {
    setSaving(true);
    setSaveState("idle");
    setSaveError(null);
    const num = (value: string) => (value ? Number(value) : undefined);
    try {
      const next = await apiFetch<EvaluationView>(`/api/v1/admin/ai-quality/interactions/${questionId}/review`, {
        method: "PUT",
        json: {
          accuracy: num(accuracy),
          relevance: num(relevance),
          completeness: num(completeness),
          clarity: num(clarity),
          flags,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      setEvaluations((current) => ({ ...current, HUMAN: next }));
      setSaveState("saved");
    } catch (error) {
      setSaveState("error");
      setSaveError(message(error));
    } finally {
      setSaving(false);
    }
  }

  const toggleFlag = (flag: HumanReviewFlag) => setFlags((current) => (current.includes(flag) ? current.filter((item) => item !== flag) : [...current, flag]));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        {EVALUATOR_KINDS.map((kind) => {
          const evaluation = evaluations[kind];
          return (
            <section key={kind} aria-label={EVALUATOR_LABELS[kind]} className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-4">
              <div>
                <h3 className="text-sm font-semibold">{EVALUATOR_LABELS[kind]}</h3>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{BLURB[kind]}</p>
              </div>
              {evaluation ? (
                <>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">Relevance</dt>
                    <dd className="text-right tabular-nums">{fmtScore(evaluation.relevance)}</dd>
                    <dt className="text-muted-foreground">Completeness</dt>
                    <dd className="text-right tabular-nums">{fmtScore(evaluation.completeness)}</dd>
                    <dt className="text-muted-foreground">Clarity</dt>
                    <dd className="text-right tabular-nums">{fmtScore(evaluation.clarity)}</dd>
                    <dt className="text-muted-foreground">Accuracy</dt>
                    <dd className="text-right tabular-nums">{kind === "HUMAN" ? fmtScore(evaluation.accuracy) : "not assessed"}</dd>
                    {evaluation.groundedness ? (
                      <>
                        <dt className="text-muted-foreground">Chapter match</dt>
                        <dd className="text-right">{GROUNDEDNESS_LABELS[evaluation.groundedness]}</dd>
                      </>
                    ) : null}
                  </dl>
                  {evaluation.flags.length > 0 ? (
                    <p className="text-xs">
                      <span className="font-medium">Flags: </span>
                      {evaluation.flags.map((flag) => EVALUATION_FLAG_LABELS[flag] ?? flag).join(", ")}
                    </p>
                  ) : null}
                  {Object.entries(evaluation.rationale).length > 0 ? (
                    <ul className="space-y-1 text-xs leading-5 text-muted-foreground">
                      {Object.entries(evaluation.rationale).map(([key, text]) => (
                        <li key={key}>
                          <span className="font-medium capitalize text-foreground">{key}: </span>
                          {text}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="mt-auto text-[11px] text-muted-foreground">
                    {evaluation.model ? `${evaluation.model} · ` : ""}
                    <time dateTime={evaluation.updatedAt}>{new Date(evaluation.updatedAt).toLocaleString()}</time>
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {kind === "RULE"
                    ? "No heuristic check was stored for this answer."
                    : kind === "AI"
                      ? "Not run yet."
                      : "Nobody has reviewed this answer yet."}
                </p>
              )}
              {kind === "AI" ? (
                <div className="space-y-2">
                  <Button type="button" size="sm" variant="outline" disabled={running || !canEvaluate} onClick={() => void runAi()}>
                    {running ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                    {running ? "Evaluating..." : evaluation ? "Run again" : "Run AI evaluation"}
                  </Button>
                  {!canEvaluate ? <p className="text-xs text-muted-foreground">The text is no longer stored, so this cannot be evaluated.</p> : null}
                  {aiError ? (
                    <p role="alert" className="text-xs text-destructive">
                      {aiError}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>

      <section aria-label="Human review" className="space-y-4 rounded-2xl border border-border/80 bg-card p-4 sm:p-6">
        <div>
          <h3 className="text-sm font-semibold">{human ? "Update your review" : "Review this answer"}</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Only score accuracy if you have checked the answer against a reliable source. Leave it blank otherwise. Saving replaces the earlier human review of this answer.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <ScoreSelect label="Accuracy (verified)" value={accuracy} onChange={setAccuracy} options={ACCURACY_OPTIONS} />
          <ScoreSelect label="Relevance" value={relevance} onChange={setRelevance} options={SCORE_OPTIONS} />
          <ScoreSelect label="Completeness" value={completeness} onChange={setCompleteness} options={SCORE_OPTIONS} />
          <ScoreSelect label="Clarity" value={clarity} onChange={setClarity} options={SCORE_OPTIONS} />
        </div>
        <fieldset>
          <legend className="text-xs font-medium text-muted-foreground">Problems you found</legend>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {HUMAN_REVIEW_FLAGS.map((flag) => (
              <label key={flag} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" checked={flags.includes(flag)} onChange={() => toggleFlag(flag)} className="size-4 accent-primary" />
                {EVALUATION_FLAG_LABELS[flag]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-xs font-medium text-muted-foreground">
          Note (optional)
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={AI_QUALITY_LIMITS.reviewNoteMax} rows={3} className="mt-1" placeholder="What is wrong or missing, and what the source says." />
          <span className="mt-1 block text-[11px]">Notes are removed with the question text after the retention period.</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={saving} onClick={() => void save()}>
            {saving ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
            Save review
          </Button>
          <p role="status" aria-live="polite" className="text-sm">
            {saveState === "saved" ? <span className="text-emerald-600 dark:text-emerald-400">Review saved.</span> : null}
            {saveState === "error" ? <span className="text-destructive">{saveError}</span> : null}
          </p>
        </div>
      </section>
    </div>
  );
}

function ScoreSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }> }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)} className={adminSelectClassName}>
        <option value="">Not assessed</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
