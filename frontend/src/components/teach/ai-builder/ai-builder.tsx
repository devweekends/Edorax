"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, ChevronDown, ClipboardList, FileText, Link2, Loader2, Search, Send, Sparkles, Upload, X } from "lucide-react";
import { ReadableMarkdown } from "./readable-markdown";
import type {
  BuilderCostRow, BuilderEvent, BuilderFinding, BuilderGate, BuilderGrounding, BuilderIntake, BuilderResearch, BuilderRun, BuilderRunSummary, BuilderStatus,
} from "@/shared/ai-builder/api";
import { ApiError } from "@/lib/api-client";
import { builderApi } from "@/lib/ai-builder";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// The AI course builder pages share these pieces:
//   (started from Create course on My courses; /ai-builder itself redirects there)
//   /ai-builder/new        Start        topic, material (files, links, notes), grounding; shows progress, then goes to the chat
//   /ai-builder/chat/[id]  BuilderChat  a short chat, then Build
//   /ai-builder/runs/[id]  Run          progress, readable reviews, and Add to my courses

const FIELD = "w-full rounded-lg border bg-background px-3.5 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-primary";
const CARD = "rounded-2xl border bg-card p-6";
/** Every screen fades in, so moving between steps feels continuous. */
const ENTER = "animate-in fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none";

const money = (value: number) => `$${value.toFixed(value < 1 ? 3 : 2)}`;
const failure = (error: unknown) => (error instanceof ApiError ? error.message : "Something went wrong. Try again.");

const StatusContext = createContext<BuilderStatus | null>(null);

export function BuilderStatusProvider({ status, children }: { status: BuilderStatus; children: ReactNode }) {
  return <StatusContext.Provider value={status}>{children}</StatusContext.Provider>;
}

function useBuilderStatus(): BuilderStatus {
  const status = useContext(StatusContext);
  if (!status) throw new Error("The AI builder pages must sit inside BuilderStatusProvider.");
  return status;
}

function BackLink({ href = "/courses", children = "My courses" }: { href?: string; children?: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground">
      <ArrowLeft className="size-3.5" /> {children}
    </Link>
  );
}

function Spinner({ label }: { label: string }) {
  return <span className="inline-flex items-center gap-2"><Loader2 className="size-4 animate-spin" />{label}</span>;
}

/** A section the reader can open. Used for anything an end user does not need to see first. */
function More({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group rounded-xl border">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-foreground">
        {title}
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t px-4 py-4">{children}</div>
    </details>
  );
}

// ─── Status ─────────────────────────────────────────────────────────────────

const STATUS_TEXT: Record<BuilderRunSummary["status"], string> = {
  running: "Building",
  waiting: "Waiting for you",
  paused: "Paused",
  failed: "Stopped with a problem",
  done: "Ready",
  cancelled: "Stopped",
};

function StatusPill({ status }: { status: BuilderRunSummary["status"] }) {
  const attention = status === "waiting" || status === "done";
  return (
    <span className={cn("shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium", attention ? "border-primary text-primary" : "text-muted-foreground")}>
      {STATUS_TEXT[status] ?? status}
    </span>
  );
}

// ─── Start ──────────────────────────────────────────────────────────────────

const EXAMPLES = ["Git for beginners", "Customer service basics", "Personal budgeting"];

const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const isWebLink = (value: string) => { try { return /^https?:$/.test(new URL(value).protocol); } catch { return false; } };

/** One numbered section of the start form. */
function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className={cn(CARD, "space-y-4")}>
      <header className="flex items-start gap-3">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-primary text-xs font-semibold text-primary">{n}</span>
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
          {hint && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{hint}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

/** Shown while the first request runs, so the instructor sees what is happening and nothing can be clicked twice. */
function StartProgress({ stages, current }: { stages: string[]; current: number }) {
  return (
    <section className={cn(CARD, ENTER, "mx-auto max-w-xl py-10")} role="status" aria-live="polite">
      <div className="flex items-center gap-3">
        <Loader2 className="size-5 animate-spin text-primary" />
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Setting up your course</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Keep this page open. You will go to the chat when it is ready.</p>
      <ol className="mt-6 space-y-3">
        {stages.map((label, index) => {
          const done = index < current;
          const active = index === current;
          return (
            <li key={label} className="flex items-center gap-3 text-sm">
              <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px]", done ? "border-primary bg-primary text-primary-foreground" : active ? "border-primary text-primary" : "text-muted-foreground")}>
                {done ? <Check className="size-3" /> : active ? <Loader2 className="size-3 animate-spin" /> : index + 1}
              </span>
              <span className={cn(done || active ? "text-foreground" : "text-muted-foreground", active && "font-medium")}>{label}</span>
            </li>
          );
        })}
      </ol>
      <div className="mt-6 h-1.5 overflow-hidden rounded-full border" aria-hidden>
        <div className="h-full bg-primary transition-all duration-700" style={{ width: `${((current + 0.5) / stages.length) * 100}%` }} />
      </div>
    </section>
  );
}

export function Start() {
  const router = useRouter();
  const status = useBuilderStatus();
  const [topic, setTopic] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [urls, setUrls] = useState("");
  const [pasted, setPasted] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const urlList = urls.split("\n").map((line) => line.trim()).filter(Boolean);
  const badLinks = urlList.filter((link) => !isWebLink(link));
  const hasMaterial = files.length > 0 || urlList.length > 0 || pasted.trim().length > 0;
  const canStart = topic.trim().length >= 2 && badLinks.length === 0 && !busy;
  // With no material there is nothing to stay close to, so the builder is free. With material it follows it.
  const grounding: BuilderGrounding = !hasMaterial ? "open" : onlyMine ? "strict" : "hybrid";
  const stages = [...(hasMaterial ? ["Uploading and reading your material"] : []), "Starting the interview", "Opening your chat"];

  function addFiles(list: FileList | File[]) {
    const incoming = Array.from(list);
    setFiles((current) => [...current, ...incoming.filter((file) => !current.some((c) => c.name === file.name && c.size === file.size))]);
  }

  async function start() {
    setBusy(true);
    setStage(0);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const inline = pasted.trim() ? [{ title: "Pasted notes", text: pasted }] : [];
      let sourceSetId: string | undefined;
      if (hasMaterial) {
        sourceSetId = files.length
          ? (await builderApi.uploadFiles(files, { urls: urlList, inline })).id
          : (await builderApi.addSources({ urls: urlList, inline })).id;
        setStage(1);
      }
      const intake = await builderApi.startIntake({ topic: topic.trim(), grounding, sourceSetId });
      setStage(stages.length - 1);
      router.push(`/ai-builder/chat/${intake.id}`);
    } catch (e) {
      setError(failure(e));
      setBusy(false);
    }
  }

  if (busy) return <StartProgress stages={stages} current={stage} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
      <div className={cn("space-y-4", ENTER)}>
        <BackLink />

        <Step n={1} title="What do you want to teach?" hint="A sentence is enough. The builder asks follow-up questions about your learners, level and goals next.">
          <textarea
            id="ab-topic"
            aria-label="Course topic"
            rows={4}
            autoFocus
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={4000}
            className={cn(FIELD, "resize-none text-base")}
            placeholder="For example: a practical Git course for junior developers who have never used version control"
          />
          {!topic && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Try:</span>
              {EXAMPLES.map((example) => (
                <button key={example} type="button" onClick={() => setTopic(example)} className="rounded-full border px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                  {example}
                </button>
              ))}
            </div>
          )}
        </Step>

        <Step n={2} title="Your material" hint="Optional. Add slides, documents, links or notes and the course is built from them. Skip it and the builder researches the web for you.">
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground"><FileText className="size-3.5" /> Files</p>
            <label
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
              className={cn("flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-6 text-center transition-colors hover:bg-muted", dragging && "border-primary bg-muted")}
            >
              <Upload className="size-5 text-muted-foreground" />
              <span className="text-sm font-medium text-foreground">Drop files here or choose from your computer</span>
              <span className="text-xs text-muted-foreground">PDF, Word, text or Markdown</span>
              <input type="file" multiple className="sr-only" onChange={(e) => { addFiles(e.target.files ?? []); e.target.value = ""; }} />
            </label>
            {files.length > 0 && (
              <ul className="mt-2 divide-y overflow-hidden rounded-lg border">
                {files.map((file) => (
                  <li key={`${file.name}-${file.size}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-foreground">{file.name}</span>
                    <span className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                      {fileSize(file.size)}
                      <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((f) => f !== file))} className="rounded p-0.5 hover:bg-muted hover:text-foreground"><X className="size-3.5" /></button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <label htmlFor="ab-urls" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground"><Link2 className="size-3.5" /> Links</label>
            <textarea id="ab-urls" rows={3} value={urls} onChange={(e) => setUrls(e.target.value)} className={FIELD} placeholder={"https://example.com/guide\nhttps://example.com/handbook.pdf"} />
            <p className={cn("mt-1 text-xs", badLinks.length ? "text-destructive" : "text-muted-foreground")} role={badLinks.length ? "alert" : undefined}>
              {badLinks.length
                ? `Not a web link: ${badLinks[0]!.slice(0, 60)}. Links must start with http:// or https://.`
                : urlList.length ? `${urlList.length} link${urlList.length === 1 ? "" : "s"} added. Public pages only.` : "One link per line. Public pages only."}
            </p>
          </div>

          <div>
            <label htmlFor="ab-paste" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground"><ClipboardList className="size-3.5" /> Notes</label>
            <textarea id="ab-paste" rows={4} value={pasted} onChange={(e) => setPasted(e.target.value)} className={FIELD} placeholder="Paste an outline, syllabus or any text the course should use" />
          </div>
        </Step>

        <Step n={3} title="How closely should it follow your material?" hint={hasMaterial ? undefined : "Add material above to choose. Without it the builder is free to use general knowledge and web research."}>
          <div className={cn("grid gap-3 sm:grid-cols-2", !hasMaterial && "pointer-events-none opacity-50")} role="radiogroup" aria-label="Grounding">
            {([
              [false, "Use my material and general knowledge", "The builder follows your material and fills gaps from the web and its own knowledge."],
              [true, "Use only my material", "Nothing is added from outside. Web research is switched off."],
            ] as const).map(([value, title, text]) => (
              <button key={title} type="button" role="radio" aria-checked={onlyMine === value} disabled={!hasMaterial} onClick={() => setOnlyMine(value)}
                className={cn("rounded-xl border p-4 text-left transition-colors hover:bg-muted", onlyMine === value && hasMaterial ? "border-primary" : "")}>
                <span className="flex items-center justify-between gap-2 text-sm font-semibold text-foreground">{title}{onlyMine === value && hasMaterial && <Check className="size-4 text-primary" />}</span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">{text}</span>
              </button>
            ))}
          </div>
        </Step>
      </div>

      <aside className={cn(CARD, ENTER, "space-y-5 lg:sticky lg:top-6")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">Your request</h2>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Topic</dt><dd className={cn("font-medium", topic.trim().length >= 2 ? "text-foreground" : "text-muted-foreground")}>{topic.trim().length >= 2 ? "Added" : "Needed"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Files</dt><dd className="font-medium text-foreground">{files.length}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Links</dt><dd className="font-medium text-foreground">{urlList.length}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Notes</dt><dd className="font-medium text-foreground">{pasted.trim() ? "Added" : "None"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Sources</dt><dd className="font-medium text-foreground">{grounding === "open" ? "Web research" : grounding === "hybrid" ? "Yours + web" : "Yours only"}</dd></div>
          </dl>
        </div>

        <div className="border-t pt-4">
          <h2 className="text-sm font-semibold text-foreground">What happens next</h2>
          <ol className="mt-3 space-y-2 text-xs leading-5 text-muted-foreground">
            <li><span className="font-medium text-foreground">1. Interview.</span> A short chat about your learners and goals.</li>
            <li><span className="font-medium text-foreground">2. Build.</span> The AI plans and writes the course. You approve the outline and the plans.</li>
            <li><span className="font-medium text-foreground">3. Review.</span> Read every chapter. Nothing reaches your courses until you add it.</li>
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">Spending limit per course: <span className="font-medium text-foreground">{money(status.maxBudgetUsd)}</span></p>
        </div>

        {error && <p role="alert" className="rounded-lg border border-destructive px-3 py-2 text-xs text-destructive">{error}</p>}
        <Button size="lg" className="w-full" disabled={!canStart} onClick={start}>
          Continue <Send className="size-4" />
        </Button>
      </aside>
    </div>
  );
}

// ─── Chat ───────────────────────────────────────────────────────────────────

const humanize = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());

/** The brief as short readable lines. Nested or long values are left out; the full text stays in the run files. */
function briefLines(brief: Record<string, unknown>): { label: string; value: string }[] {
  const skip = new Set(["slug", "id", "version"]);
  const lines: { label: string; value: string }[] = [];
  for (const [key, raw] of Object.entries(brief)) {
    if (skip.has(key)) continue;
    const value = typeof raw === "string" ? raw : Array.isArray(raw) && raw.every((item) => typeof item === "string") ? raw.join(", ") : typeof raw === "number" ? String(raw) : "";
    if (value && value.length <= 400) lines.push({ label: humanize(key), value });
  }
  // The things an instructor cares about first.
  const order = ["title", "learner", "outcome", "topics", "difficulty", "modules", "hours"];
  const rank = (label: string) => { const i = order.indexOf(label.toLowerCase()); return i === -1 ? order.length : i; };
  return lines.sort((a, b) => rank(a.label) - rank(b.label)).slice(0, 8);
}

function TypingDots() {
  return (
    <div className="flex items-center gap-1 px-1 py-1" role="status" aria-label="The builder is writing">
      {[0, 150, 300].map((delay) => (
        <span key={delay} className="size-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${delay}ms` }} />
      ))}
    </div>
  );
}

function Bubble({ role, children }: { role: "instructor" | "assistant"; children: string }) {
  const mine = role === "instructor";
  return (
    <div className={cn("flex flex-col gap-1", ENTER, mine ? "items-end" : "items-start")}>
      <span className="px-1 text-[11px] font-medium text-muted-foreground">{mine ? "You" : "Course builder"}</span>
      <div className={cn("max-w-[85%] rounded-2xl border px-4 py-3 text-sm", mine ? "whitespace-pre-wrap rounded-br-md border-primary bg-primary text-primary-foreground" : "rounded-bl-md bg-background")}>
        {/* The builder writes short Markdown: bold labels, bullets. The instructor's own text stays as typed. */}
        {mine ? children : <div className="[&_li]:leading-6 [&_p]:my-1.5 [&_p]:leading-6"><ReadableMarkdown text={children} /></div>}
      </div>
    </div>
  );
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

const LANES = [
  ["topic", "About your topic"],
  ["expert", "What experts say about teaching it"],
] as const;

/** What the builder is looking up, in two lanes. Kept beside the chat, small, so it never competes with the questions. */
function ResearchCard({ research }: { research: BuilderResearch }) {
  const running = research.status === "running";
  const active = research.queries.filter((q) => q.status === "running");
  const laneName = (lane?: string) => (lane === "expert" ? "What experts say" : "About your topic");
  return (
    <section className="rounded-2xl border bg-card p-4 text-xs" aria-live="polite">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        {running ? <Loader2 className="size-4 animate-spin text-primary" /> : <Search className="size-4 text-primary" />}
        Our research
      </h3>
      <p className="mt-1 text-muted-foreground">
        {running ? "We are looking things up while you chat." : research.sources.length ? `We read ${research.sources.length} page${research.sources.length === 1 ? "" : "s"}. Our questions are based on them.` : (research.issue ?? "We could not read any pages this time.")}
      </p>
      {active.length > 0 && (
        <div className={cn("mt-3 rounded-lg border border-primary bg-primary/5 p-3", ENTER)} role="status">
          <p className="flex items-center gap-1.5 font-semibold text-primary"><Loader2 className="size-3.5 animate-spin" /> Researching now</p>
          <ul className="mt-2 space-y-2">
            {active.map((q) => (
              <li key={q.query} className="text-foreground">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{laneName(q.lane)}</span>
                <span className="line-clamp-3">{q.query}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-primary/10" aria-hidden><div className="h-full w-1/3 animate-pulse rounded-full bg-primary" /></div>
        </div>
      )}
      {LANES.map(([lane, title]) => {
        const queries = research.queries.filter((q) => (q.lane ?? "topic") === lane && q.status !== "running");
        const sources = research.sources.filter((source) => (source.lane ?? "topic") === lane);
        if (!queries.length) return null;
        return (
          <div key={lane} className="mt-3 border-t pt-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
            <ul className="mt-1.5 space-y-1">
              {queries.map((q) => (
                <li key={q.query} className={cn("flex items-start gap-1.5", q.status === "failed" ? "text-muted-foreground line-through" : "text-foreground")}>
                  {q.status === "running" ? <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin text-muted-foreground" /> : q.status === "done" ? <Check className="mt-0.5 size-3 shrink-0 text-primary" /> : <X className="mt-0.5 size-3 shrink-0 text-muted-foreground" />}
                  <span className="line-clamp-2">{q.query}</span>
                </li>
              ))}
            </ul>
            {sources.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-primary underline-offset-2 hover:underline">Show what we read ({sources.length})</summary>
                <ul className="mt-2 space-y-1.5">
                  {sources.map((source) => (
                    <li key={source.url} className="min-w-0">
                      <a href={source.url} target="_blank" rel="noreferrer noopener" className="line-clamp-2 text-foreground underline-offset-2 hover:underline">{source.title}</a>
                      <span className="text-muted-foreground">{hostOf(source.url)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** What the builder concluded from the research, in short points that grow as the chat goes on. */
function FindingsCard({ findings }: { findings: BuilderFinding[] }) {
  if (!findings.length) return null;
  return (
    <section className={cn("rounded-2xl border bg-card p-4", ENTER)}>
      <h3 className="text-sm font-semibold text-foreground">What we have learned</h3>
      <ul className="mt-3 space-y-3">
        {findings.map((finding) => (
          <li key={`${finding.lane}-${finding.text}`} className="text-xs leading-5 text-foreground">
            <span className="mb-0.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span className={cn("rounded border px-1.5 py-px", finding.lane === "expert" && "border-primary text-primary")}>{finding.lane === "expert" ? "Expert" : "Topic"}</span>
              {finding.basis === "web" ? "From the web" : "Established research"}
            </span>
            {finding.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The details a course needs, ticked off as the chat settles them. Replaces a list of raw field names. */
function ChecklistCard({ progress, ready }: { progress: BuilderIntake["progress"]; ready: boolean }) {
  if (!progress.items?.length) return null;
  return (
    <section className="rounded-2xl border bg-card p-4">
      <h3 className="text-sm font-semibold text-foreground">Details covered</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">{ready ? "All settled." : `${progress.done} of ${progress.total}`}</p>
      <ul className="mt-3 space-y-1.5">
        {progress.items.map((item) => (
          <li key={item.label} className={cn("flex items-center gap-2 text-xs", item.done ? "text-foreground" : "text-muted-foreground")}>
            <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-full border", item.done && "border-primary bg-primary text-primary-foreground")}>
              {item.done && <Check className="size-2.5" />}
            </span>
            {item.label}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BuilderChat({ initial }: { initial: BuilderIntake }) {
  const status = useBuilderStatus();
  const router = useRouter();
  const [intake, setIntake] = useState(initial);
  const [pending, setPending] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [budget, setBudget] = useState(Math.min(5, status.maxBudgetUsd));
  const [approvePlans, setApprovePlans] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const readyPanel = useRef<HTMLDivElement>(null);
  const busy = pending !== null || launching;

  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
  }, [intake.messages.length, pending]);

  // While a web search is out, check on it. Only the research part is taken, so a reply being written is never overwritten.
  const researching = intake.research.status === "running";
  useEffect(() => {
    if (!researching) return;
    const timer = setInterval(() => {
      builderApi.intake(intake.id).then((fresh) => setIntake((current) => ({ ...current, research: fresh.research }))).catch(() => { /* try again on the next tick */ });
    }, 2500);
    return () => clearInterval(timer);
  }, [researching, intake.id]);

  // When the brief becomes ready, bring the Build panel into view.
  useEffect(() => {
    if (intake.ready && pending === null) readyPanel.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [intake.ready, pending]);

  async function send(message: string) {
    const clean = message.trim();
    if (!clean || busy) return;
    setPending(clean);
    setText("");
    setError(null);
    try {
      setIntake(await builderApi.say(intake.id, clean));
    } catch (e) {
      setError(failure(e));
      setText(clean);
    } finally {
      setPending(null);
      input.current?.focus();
    }
  }

  async function launch() {
    setLaunching(true);
    setError(null);
    try {
      const { runId } = await builderApi.launch(intake.id, { budgetUsd: budget, approvePlans, maxRounds: 2 });
      router.push(`/ai-builder/runs/${runId}`);
    } catch (e) {
      setError(failure(e));
      setLaunching(false);
    }
  }

  const lines = briefLines(intake.draftBrief);
  const shown = intake.messages.length ? intake.messages : [{ role: "assistant" as const, text: intake.reply, at: "" }];

  const picked = (suggestion: string) => text.split("\n").some((line) => line.trim() === suggestion);
  function togglePick(suggestion: string) {
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    setText((lines.includes(suggestion) ? lines.filter((line) => line !== suggestion) : [...lines, suggestion]).join("\n"));
    input.current?.focus();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start">
    <section className={cn("overflow-hidden rounded-2xl border bg-card", ENTER)}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-6 py-4">
        <div className="min-w-0">
          <BackLink />
          <h2 className="mt-2 truncate text-base font-semibold text-foreground">{intake.topic}</h2>
        </div>
        <div className="w-40 shrink-0 text-right">
          <span className={cn("text-xs font-medium transition-colors", intake.ready ? "text-primary" : "text-muted-foreground")}>
            {intake.ready ? "Ready to build" : `${intake.progress.done} of ${intake.progress.total} details covered`}
          </span>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full border" role="progressbar" aria-label="Course details covered" aria-valuemin={0} aria-valuemax={intake.progress.total} aria-valuenow={intake.progress.done}>
            <div className="h-full bg-primary transition-all duration-500" style={{ width: `${intake.progress.total ? (intake.progress.done / intake.progress.total) * 100 : 0}%` }} />
          </div>
        </div>
      </header>

      <div ref={scroller} className="h-[min(50vh,480px)] space-y-4 overflow-y-auto bg-muted/30 px-6 py-5" aria-live="polite">
        {shown.map((message, index) => (
          <Bubble key={index} role={message.role}>{message.text}</Bubble>
        ))}
        {pending && <Bubble role="instructor">{pending}</Bubble>}
        {pending && (
          <div className={cn("flex flex-col items-start gap-1", ENTER)}>
            <span className="px-1 text-[11px] font-medium text-muted-foreground">Course builder</span>
            <div className="rounded-2xl rounded-bl-md border bg-background px-3 py-2"><TypingDots /></div>
          </div>
        )}
      </div>

      <div className="border-t px-6 py-4">
        {intake.suggestions.length > 0 && !intake.ready && !busy && (
          <div className="mb-3">
            <p className="mb-2 text-xs font-medium text-muted-foreground">Pick one or more, or type your own</p>
            <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Suggested answers">
              {intake.suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  aria-pressed={picked(suggestion)}
                  onClick={() => togglePick(suggestion)}
                  className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted", picked(suggestion) ? "border-primary bg-primary/5 text-foreground" : "text-foreground")}
                >
                  <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border", picked(suggestion) && "border-primary bg-primary text-primary-foreground")}>
                    {picked(suggestion) && <Check className="size-3" />}
                  </span>
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <textarea
            ref={input}
            rows={2}
            value={text}
            disabled={busy}
            aria-label="Your answer"
            placeholder={intake.ready ? "Anything to add? Or build below." : "Type your answer, or pick from the options above"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }}
            className={cn(FIELD, "resize-none")}
          />
          <Button type="submit" disabled={busy || !text.trim()} aria-label="Send">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          </Button>
        </form>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </div>

      {intake.ready && (
        <div ref={readyPanel} className={cn("border-t border-primary px-6 py-6", ENTER)}>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Check className="size-4 text-primary" /> Here is what we will build</h3>
          {status.demo && <p className="mt-2 rounded-lg border border-primary px-3 py-2 text-xs text-primary">Demo mode: this sample brief is fixed and ignores your topic. With a real model, it is written from your answers.</p>}
          {lines.length > 0 && (
            <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {lines.map((line) => (
                <div key={line.label}>
                  <dt className="text-xs text-muted-foreground">{line.label}</dt>
                  <dd className="text-foreground">{line.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="mt-4 text-xs text-muted-foreground">You will review the roadmap and the finished course. Nothing is added to your courses until you say so.</p>
          <div className="mt-4">
            <More title="Advanced options">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ab-budget" className="text-sm font-medium text-foreground">Spending limit (USD)</label>
                  <input id="ab-budget" type="number" min={0.5} max={status.maxBudgetUsd} step={0.5} value={budget} onChange={(e) => setBudget(Number(e.target.value))} className={cn(FIELD, "mt-1")} />
                  <p className="mt-1 text-xs text-muted-foreground">The build stops before it goes over this. Up to {money(status.maxBudgetUsd)}.</p>
                </div>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={approvePlans} onChange={(e) => setApprovePlans(e.target.checked)} className="mt-1" />
                  <span><span className="font-medium text-foreground">Let me read each module plan</span><span className="block text-xs text-muted-foreground">An extra review step. It is the easiest time to change direction.</span></span>
                </label>
              </div>
            </More>
          </div>
          <Button size="lg" className="mt-5 w-full" disabled={busy || !(budget > 0) || budget > status.maxBudgetUsd} onClick={launch}>
            {launching ? <Spinner label="Starting your build..." /> : <>Build my course <Sparkles className="size-4" /></>}
          </Button>
        </div>
      )}
    </section>
    <aside className="space-y-4 lg:sticky lg:top-6">
      <ChecklistCard progress={intake.progress} ready={intake.ready} />
      <FindingsCard findings={intake.findings ?? []} />
      {(intake.research.status !== "none" || intake.research.issue) && <ResearchCard research={intake.research} />}
    </aside>
    </div>
  );
}

// ─── Run ────────────────────────────────────────────────────────────────────

const STAGES = ["Roadmap", "Module plans", "Writing", "Final review"];

/** Which of the four stages the build is in, from the gates the engine has opened and closed. */
function stageOf(run: BuilderRun, gates: BuilderGate[]): number {
  if (run.status === "done") return STAGES.length;
  const open = gates.find((gate) => gate.status === "open");
  if (open?.kind === "roadmap") return 0;
  if (open?.kind === "plans") return 1;
  if (open?.kind === "publish") return 3;
  const approved = (kind: string) => gates.some((gate) => gate.kind === kind && gate.status === "approved");
  if (approved("publish")) return 3;
  if (approved("plans")) return 2;
  if (approved("roadmap")) return 1;
  return 0;
}

function Stepper({ stage, needsYou }: { stage: number; needsYou: boolean }) {
  return (
    <ol className="mt-5 grid grid-cols-4 gap-2" aria-label="Build stages">
      {STAGES.map((label, index) => {
        const done = index < stage;
        const current = index === stage;
        return (
          <li key={label} className="min-w-0">
            <div className={cn("h-1.5 rounded-full border transition-colors duration-500", done || current ? "border-primary bg-primary" : "bg-muted", current && !needsYou && "animate-pulse")} />
            <p className={cn("mt-1.5 truncate text-xs transition-colors", done || current ? "font-medium text-foreground" : "text-muted-foreground")}>
              {done && <Check className="mr-0.5 inline size-3 text-primary" />}{label}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

const GATE_COPY: Record<string, { title: string; help: string; approve: string }> = {
  roadmap: { title: "Review the roadmap", help: "This is the list of modules and what each one teaches. Check the order and the scope.", approve: "Looks good, continue" },
  plans: { title: "Review the module plans", help: "Each plan outlines one module. Now is the easiest time to say something is too much or in the wrong place.", approve: "Looks good, continue" },
  publish: { title: "Review your course", help: "Read the chapters. When you approve, the course is finished and you can add it to your courses.", approve: "Approve the course" },
};

type Tab = { key: string; label: string; paths: string[] };

/** A readable name for a file the engine wrote. Files with no reader-friendly name are left out. */
function labelFor(path: string): string | null {
  if (/^roadmap\/.+\.md$/.test(path) && !/review/.test(path)) return "Roadmap";
  const plan = path.match(/^modules\/(\d+)\/plan\.md$/);
  if (plan) return `Module ${plan[1]} plan`;
  const chapter = path.match(/^package\/[^/]+\/(\d+\.\d+)-(.+)\.md$/);
  if (chapter) {
    const words = chapter[2]!.replace(/-/g, " ");
    return `${chapter[1]} ${words.charAt(0).toUpperCase()}${words.slice(1)}`;
  }
  return null;
}

function tabsFor(gate: BuilderGate): Tab[] {
  const tabs: Tab[] = [];
  for (const path of gate.subject.read) {
    const label = labelFor(path);
    if (label) tabs.push({ key: path, label, paths: [path] });
  }
  if (gate.subject.reports.length) tabs.push({ key: "notes", label: "Reviewer notes", paths: gate.subject.reports });
  return tabs;
}

export function Run({ runId }: { runId: string }) {
  const status = useBuilderStatus();
  const [run, setRun] = useState<BuilderRun | null>(null);
  const [gates, setGates] = useState<BuilderGate[]>([]);
  const [events, setEvents] = useState<BuilderEvent[]>([]);
  const [costs, setCosts] = useState<BuilderCostRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const lastEvent = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const [nextRun, nextGates, nextEvents, nextCosts] = await Promise.all([
        builderApi.run(runId), builderApi.gates(runId), builderApi.events(runId, lastEvent.current), builderApi.costs(runId),
      ]);
      setRun(nextRun);
      setGates(nextGates);
      setCosts(nextCosts);
      if (nextEvents.length) {
        lastEvent.current = Math.max(lastEvent.current, nextEvents[nextEvents.length - 1]!.id);
        // Two refreshes can overlap (first load, then the timer), so keep each event once.
        setEvents((current) => {
          const seen = new Set(current.map((event) => event.id));
          return [...current, ...nextEvents.filter((event) => !seen.has(event.id))];
        });
      }
      setError(null);
    } catch (e) {
      setError(failure(e));
    }
  }, [runId]);

  const active = !run || run.status === "running" || run.status === "waiting" || run.status === "paused";
  useEffect(() => {
    void refresh();
    if (!active) return;
    const timer = setInterval(() => void refresh(), 2500);
    return () => clearInterval(timer);
  }, [refresh, active]);

  if (!run) {
    return error ? (
      <p role="alert" className={cn(CARD, "text-sm text-destructive")}>{error}</p>
    ) : (
      <div className={cn(CARD, "space-y-4")} aria-busy="true">
        <div className="h-5 w-56 animate-pulse rounded bg-muted" />
        <div className="h-2 animate-pulse rounded bg-muted" />
        <div className="h-40 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  const openGate = gates.find((gate) => gate.status === "open");
  const stage = stageOf(run, gates);
  const working = !openGate && (run.status === "running" || run.status === "waiting");

  return (
    <section className={cn(CARD, ENTER)}>
      <BackLink />
      <div className="mt-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold tracking-tight text-foreground">{run.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {run.status === "done" ? "Your course is ready." : openGate ? "It is your turn to review." : run.status === "failed" ? "The build stopped with a problem." : run.status === "cancelled" ? "This build was stopped." : "Building your course. You can leave this page open or come back later."}
          </p>
        </div>
        <StatusPill status={openGate ? "waiting" : run.status} />
      </div>

      <Stepper stage={stage} needsYou={Boolean(openGate)} />
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      {(run.status === "failed" || run.status === "cancelled") && run.statusNote && <p className="mt-3 text-sm text-muted-foreground">{run.statusNote}</p>}

      {openGate && <GateReview key={openGate.id} runId={runId} gate={openGate} onDecided={refresh} />}
      {run.status === "done" && <ImportPanel runId={runId} status={status} />}

      {working && (
        <div className={cn("mt-6 flex items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-4 text-sm text-muted-foreground", ENTER)}>
          <span className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> {STAGES[Math.min(stage, STAGES.length - 1)]} in progress. This page updates by itself.</span>
          <button type="button" className="text-xs underline-offset-2 transition-colors hover:text-foreground hover:underline" onClick={async () => { try { await builderApi.cancel(runId); void refresh(); } catch (e) { setError(failure(e)); } }}>Stop building</button>
        </div>
      )}

      {(costs.length > 0 || events.length > 0) && (
        <div className="mt-6">
          <More title={`Details · spent ${money(run.spentUsd)}`}>
            {costs.length > 0 && (
              <table className="w-full text-xs">
                <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-medium">Stage</th><th className="font-medium">Model</th><th className="text-right font-medium">Calls</th><th className="text-right font-medium">Cost</th></tr></thead>
                <tbody>{costs.map((row) => <tr key={`${row.stage}-${row.model}`} className="border-t"><td className="py-1">{row.stage}</td><td className="truncate">{row.model}</td><td className="text-right">{row.calls}</td><td className="text-right">{money(row.cost_usd)}</td></tr>)}</tbody>
              </table>
            )}
            {events.length > 0 && (
              <ul className="mt-4 max-h-48 space-y-1 overflow-auto text-xs">
                {events.map((event) => (
                  <li key={event.id} className={cn(event.level === "error" && "text-destructive")}>
                    <span className="text-muted-foreground">{new Date(event.at).toLocaleTimeString()}</span> {event.message}
                  </li>
                ))}
              </ul>
            )}
          </More>
        </div>
      )}
    </section>
  );
}

function GateReview({ runId, gate, onDecided }: { runId: string; gate: BuilderGate; onDecided: () => Promise<void> }) {
  const copy = GATE_COPY[gate.kind] ?? { title: gate.title, help: gate.subject.summary ?? "Review this, then continue.", approve: "Looks good, continue" };
  const tabs = tabsFor(gate);
  const [active, setActive] = useState(tabs[0]?.key ?? "");
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [changing, setChanging] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const tab = tabsFor(gate).find((item) => item.key === active);
    if (!tab || texts[tab.key] !== undefined) return;
    let cancelled = false;
    Promise.all(tab.paths.map((path) => builderApi.artifact(runId, path).then((r) => r.text)))
      .then((parts) => { if (!cancelled) setTexts((current) => ({ ...current, [tab.key]: parts.join("\n\n---\n\n") })); })
      .catch((e) => { if (!cancelled) setError(failure(e)); });
    return () => { cancelled = true; };
  }, [active, gate, runId, texts]);

  async function decide(decision: "approve" | "changes") {
    setBusy(true);
    setError(null);
    try {
      await builderApi.decide(runId, gate.id, { decision, feedback: feedback.trim() || undefined });
      await onDecided();
    } catch (e) {
      setError(failure(e));
      setBusy(false);
    }
  }

  const text = texts[active];

  return (
    <div className={cn("mt-6 rounded-xl border border-primary", ENTER)}>
      <div className="px-5 pt-5">
        <h3 className="text-base font-semibold text-foreground">{copy.title}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">{copy.help}</p>
      </div>

      {tabs.length > 1 && (
        <div className="mt-4 flex gap-1 overflow-x-auto px-5 pb-1" role="tablist">
          {tabs.map((tab) => (
            <button key={tab.key} type="button" role="tab" aria-selected={tab.key === active} onClick={() => setActive(tab.key)}
              className={cn("shrink-0 rounded-full border px-3 py-1 text-xs transition-colors", tab.key === active ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <div className="mx-5 mt-3 max-h-[420px] min-h-32 overflow-y-auto rounded-lg border bg-background px-5 py-4 text-sm" role="tabpanel">
        {text !== undefined ? (
          <ReadableMarkdown text={text} />
        ) : !error && tabs.length > 0 ? (
          <div className="space-y-2" aria-busy="true"><div className="h-4 w-2/3 animate-pulse rounded bg-muted" /><div className="h-4 animate-pulse rounded bg-muted" /><div className="h-4 w-5/6 animate-pulse rounded bg-muted" /></div>
        ) : (
          <p className="text-muted-foreground">Nothing to show here.</p>
        )}
      </div>

      {gate.subject.flags.length > 0 && (
        <div className="mx-5 mt-3">
          <More title={`Things worth a look (${gate.subject.flags.length})`}>
            <ul className="space-y-1 text-xs text-foreground">{gate.subject.flags.map((flag, index) => <li key={index}>{flag}</li>)}</ul>
          </More>
        </div>
      )}

      {changing && (
        <div className={cn("mx-5 mt-4", ENTER)}>
          <label htmlFor={`fb-${gate.id}`} className="text-sm font-medium text-foreground">What should change?</label>
          <textarea id={`fb-${gate.id}`} rows={3} autoFocus value={feedback} onChange={(e) => setFeedback(e.target.value)} className={cn(FIELD, "mt-1")} placeholder="For example: make module 2 shorter and add a worked example in 1.1" />
        </div>
      )}
      {error && <p role="alert" className="mx-5 mt-3 text-sm text-destructive">{error}</p>}

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t px-5 py-4">
        {changing ? (
          <>
            <Button variant="ghost" disabled={busy} onClick={() => { setChanging(false); setFeedback(""); }}>Cancel</Button>
            <Button disabled={busy || !feedback.trim()} onClick={() => void decide("changes")}>{busy ? <Spinner label="Sending..." /> : "Send changes"}</Button>
          </>
        ) : (
          <>
            <Button variant="outline" disabled={busy} onClick={() => setChanging(true)}>Ask for changes</Button>
            <Button disabled={busy} onClick={() => void decide("approve")}>{busy ? <Spinner label="Saving..." /> : copy.approve}</Button>
          </>
        )}
      </div>
    </div>
  );
}

function ImportPanel({ runId, status }: { runId: string; status: BuilderStatus }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slug, setSlug] = useState<string | null>(null);

  async function bringIn() {
    setBusy(true);
    setError(null);
    try {
      setSlug((await builderApi.importRun(runId)).courseSlug);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409
        ? "You already have a course with this name. Rename or delete that course first, then try again."
        : failure(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("mt-6 rounded-xl border border-primary px-6 py-8 text-center", ENTER)}>
      <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="size-5" /></div>
      {slug ? (
        <>
          <h3 className="mt-3 text-lg font-semibold text-foreground">Added to your courses</h3>
          <p className="mt-1 text-sm text-muted-foreground">It is a draft. Open it to edit, add media and publish when you are ready.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link href={`/courses/${slug}/edit`} className={buttonVariants()}>Open the course</Link>
            <Link href="/courses" className={buttonVariants({ variant: "outline" })}>All my courses</Link>
          </div>
        </>
      ) : (
        <>
          <h3 className="mt-3 text-lg font-semibold text-foreground">Your course is ready</h3>
          <p className="mt-1 text-sm text-muted-foreground">Add it to your courses as a draft. You can still edit everything before you publish.</p>
          {!status.canImport && <p className="mt-3 text-xs text-destructive">Adding courses from files is not switched on for your account yet. Ask an admin to enable it.</p>}
          {error && <p role="alert" className="mx-auto mt-3 max-w-md text-sm text-destructive">{error}</p>}
          <Button size="lg" className="mt-5" disabled={busy || !status.canImport} onClick={bringIn}>
            {busy ? <Spinner label="Adding..." /> : "Add to my courses"}
          </Button>
        </>
      )}
    </div>
  );
}
