"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Highlighter,
  NotebookPen,
  Search,
  Sparkles,
  TerminalSquare,
  Trash2,
} from "lucide-react";
import { cn } from "../../lib/utils";
import {
  HIGHLIGHT_BAR_CLASS,
  HIGHLIGHT_COLORS,
  HIGHLIGHT_COLOR_LABEL,
  HIGHLIGHT_DOT_CLASS,
  HIGHLIGHT_NOTE_MAX,
  type HighlightColor,
  type HighlightNotify,
  type HighlightStore,
  type NotebookFilterTab,
  type NotebookItemKind,
  type NotebookSort,
  type NotebookSolvedItem,
  type UserHighlightView,
} from "./highlight-types";

export type HighlightsLibraryViewProps = {
  initial: UserHighlightView[];
  solvedWork?: NotebookSolvedItem[];
  store: Pick<HighlightStore, "update" | "remove">;
  notify: HighlightNotify;
  /** Web: a link to the chapter that jumps to the highlight. */
  chapterHref?: (h: UserHighlightView) => string;
  /** Web: link to a solved exercise or reflection inside its chapter. */
  solvedChapterHref?: (item: NotebookSolvedItem) => string;
  /** Web: link to an external/standalone shell lab. */
  labHref?: (labSlug: string) => string;
  /** Desktop: open the chapter inside the app. */
  onOpenChapter?: (h: UserHighlightView) => void;
  /** Height of the whole view. The page that hosts it decides. */
  className?: string;
};

const TABS: { id: NotebookFilterTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "highlights", label: "Highlights & notes" },
  { id: "code", label: "Code exercises" },
  { id: "written", label: "Written answers" },
  { id: "labs", label: "Labs" },
];

const WRITTEN_KINDS = new Set<NotebookItemKind>(["open_question", "ai_interview", "capstone"]);
const NOTE_KINDS = new Set<NotebookItemKind>(["heading_note", "learning_log"]);

function tabForKind(kind: NotebookItemKind): NotebookFilterTab {
  if (kind === "code") return "code";
  if (WRITTEN_KINDS.has(kind)) return "written";
  if (kind === "shell_lab") return "labs";
  return "highlights";
}

function isHttpUrl(value: string | null | undefined): value is string {
  return Boolean(value && /^https?:\/\//i.test(value));
}

export function highlightsToMarkdown(items: UserHighlightView[]): string {
  const lines: string[] = ["# My highlights and notes", ""];
  const grouped = new Map<string, { title: string; chapters: Map<string, { title: string; items: UserHighlightView[] }> }>();
  for (const h of items) {
    if (!grouped.has(h.courseSlug)) grouped.set(h.courseSlug, { title: h.courseTitle, chapters: new Map() });
    const course = grouped.get(h.courseSlug)!;
    if (!course.chapters.has(h.chapterId)) course.chapters.set(h.chapterId, { title: h.chapterTitle, items: [] });
    course.chapters.get(h.chapterId)!.items.push(h);
  }
  for (const course of grouped.values()) {
    lines.push(`## ${course.title}`, "");
    for (const chapter of course.chapters.values()) {
      lines.push(`### ${chapter.title}`, "");
      for (const h of chapter.items) {
        lines.push(`> ${h.quote.split("\n").join("\n> ")}`, "");
        if (h.note) lines.push(`**Note:** ${h.note.split("\n").join("\n> ")}`, "");
      }
    }
  }
  return lines.join("\n");
}

/** Exports highlights, notes, and solved work as a grouped Markdown study guide. */
export function notebookToMarkdown(highlights: UserHighlightView[], solvedWork: NotebookSolvedItem[]): string {
  const lines: string[] = ["# My highlights, notes and solved work", ""];
  type ChapterBucket = { title: string; highlights: UserHighlightView[]; solved: NotebookSolvedItem[] };
  type CourseBucket = { title: string; chapters: Map<string, ChapterBucket>; labs: NotebookSolvedItem[] };
  const grouped = new Map<string, CourseBucket>();

  const ensureCourse = (slug: string, title: string): CourseBucket => {
    let course = grouped.get(slug);
    if (!course) {
      course = { title, chapters: new Map(), labs: [] };
      grouped.set(slug, course);
    }
    return course;
  };
  const ensureChapter = (course: CourseBucket, id: string, title: string): ChapterBucket => {
    let chapter = course.chapters.get(id);
    if (!chapter) {
      chapter = { title, highlights: [], solved: [] };
      course.chapters.set(id, chapter);
    }
    return chapter;
  };

  for (const h of highlights) {
    const course = ensureCourse(h.courseSlug, h.courseTitle);
    ensureChapter(course, h.chapterId, h.chapterTitle).highlights.push(h);
  }
  for (const item of solvedWork) {
    const course = ensureCourse(item.courseSlug ?? "__other__", item.courseTitle);
    if (item.chapterId && item.chapterTitle) {
      ensureChapter(course, item.chapterId, item.chapterTitle).solved.push(item);
    } else {
      course.labs.push(item);
    }
  }

  for (const course of grouped.values()) {
    lines.push(`## ${course.title}`, "");
    for (const chapter of course.chapters.values()) {
      lines.push(`### ${chapter.title}`, "");
      for (const h of chapter.highlights) {
        lines.push(`> ${h.quote.split("\n").join("\n> ")}`, "");
        if (h.note) lines.push(`**Note:** ${h.note.split("\n").join("\n> ")}`, "");
      }
      for (const item of chapter.solved) {
        lines.push(`#### ${item.title} (${item.statusLabel})`, "");
        if (item.prompt) lines.push(item.prompt, "");
        if (item.kind === "code") {
          const lang = item.language ?? "javascript";
          lines.push(`\`\`\`${lang}`, item.answer, "\`\`\`", "");
        } else {
          if (item.answer) lines.push(item.answer, "");
          if (isHttpUrl(item.url)) lines.push(`Link: ${item.url}`, "");
          if (isHttpUrl(item.secondaryUrl)) lines.push(`Live URL: ${item.secondaryUrl}`, "");
        }
        if (item.feedback) lines.push(`**Feedback:** ${item.feedback}`, "");
      }
    }
    for (const lab of course.labs) {
      lines.push(`### ${lab.title} (${lab.statusLabel})`, "");
      if (lab.prompt) lines.push(lab.prompt, "");
      if (lab.steps && lab.steps.length > 0) {
        for (const step of lab.steps) lines.push(`- ${step}`);
        lines.push("");
      }
    }
  }
  return lines.join("\n");
}

function matchesQuery(text: string, query: string): boolean {
  if (!query) return true;
  const lower = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => lower.includes(word));
}

function matchesHighlight(h: UserHighlightView, query: string): boolean {
  return matchesQuery(`${h.quote}\n${h.note ?? ""}\n${h.chapterTitle}\n${h.courseTitle}`, query);
}

function matchesSolved(item: NotebookSolvedItem, query: string): boolean {
  return matchesQuery(
    `${item.title}\n${item.prompt ?? ""}\n${item.answer}\n${item.feedback ?? ""}\n${item.chapterTitle ?? ""}\n${item.courseTitle}`,
    query,
  );
}

const STATUS_BADGE: Record<NotebookSolvedItem["statusTone"], string> = {
  ok: "bg-ok-soft text-ok",
  pending: "bg-brand-yellow/20 text-foreground",
  neutral: "bg-muted text-muted-foreground",
};

function kindIcon(kind: NotebookItemKind) {
  switch (kind) {
    case "code":
      return Code2;
    case "ai_interview":
      return Sparkles;
    case "capstone":
      return Award;
    case "shell_lab":
      return TerminalSquare;
    case "heading_note":
    case "learning_log":
      return NotebookPen;
    default:
      return FileText;
  }
}

function CodeSnippetPreview({ code, language }: { code: string; language?: string | null }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const lines = code.split("\n");
  const collapsible = lines.length > 8;
  const shown = collapsible && !expanded ? `${lines.slice(0, 8).join("\n")}\n...` : code;

  async function copyCode() {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked in restricted browser contexts.
    }
  }

  return (
    <div className="mt-2.5 overflow-hidden rounded-lg border border-[var(--code-border)] bg-[var(--code-surface)] text-[var(--code-fg)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--code-border)] bg-[var(--code-toolbar)] px-3 py-1.5 font-mono text-xs text-[var(--code-lang-fg)]">
        <span className="uppercase">{language ?? "javascript"}</span>
        <div className="flex items-center gap-3">
          {collapsible ? (
            <button type="button" onClick={() => setExpanded((v) => !v)} className="hover:text-[var(--code-fg)] hover:underline">
              {expanded ? "Collapse" : `Expand (${lines.length} lines)`}
            </button>
          ) : null}
          <button type="button" onClick={() => void copyCode()} className="inline-flex items-center gap-1 hover:text-[var(--code-fg)]">
            {copied ? <Check className="size-3.5 text-ok" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <pre className="m-0 overflow-x-auto p-3 font-mono text-xs leading-relaxed">
        <code>{shown}</code>
      </pre>
    </div>
  );
}

function SolvedWorkCard({
  item,
  showBreadcrumb,
  chapterHref,
  labHref,
}: {
  item: NotebookSolvedItem;
  showBreadcrumb: boolean;
  chapterHref?: (item: NotebookSolvedItem) => string;
  labHref?: (labSlug: string) => string;
}) {
  const [expanded, setExpanded] = useState(false);
  const Icon = kindIcon(item.kind);
  const longAnswer = item.kind !== "code" && item.kind !== "shell_lab" && item.answer.length > 360;
  const shownAnswer = longAnswer && !expanded ? `${item.answer.slice(0, 360)}…` : item.answer;
  const href = item.labSlug && labHref ? labHref(item.labSlug) : item.chapterSlug && chapterHref ? chapterHref(item) : null;

  return (
    <li className="rounded-xl border border-border p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Icon className="size-3.5 text-primary" aria-hidden />
          {item.title}
        </span>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS_BADGE[item.statusTone])}>
          {item.statusLabel}
        </span>
        {item.filename ? <span className="font-mono text-xs text-muted-foreground">{item.filename}</span> : null}
        {showBreadcrumb ? (
          <span className="ml-auto truncate text-xs text-muted-foreground">
            {item.chapterTitle ? `${item.courseTitle} › ${item.chapterTitle}` : item.courseTitle}
          </span>
        ) : null}
      </div>

      {item.prompt ? <p className="mt-2 text-sm font-medium leading-snug text-foreground">{item.prompt}</p> : null}

      {item.kind === "code" ? (
        <CodeSnippetPreview code={item.answer} language={item.language} />
      ) : item.kind === "shell_lab" ? (
        item.steps && item.steps.length > 0 ? (
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {item.steps.map((step, i) => (
              <li key={i} className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-1 text-xs text-foreground">
                <Check className="size-3 shrink-0 text-ok" aria-hidden />
                <span>{step}</span>
              </li>
            ))}
          </ul>
        ) : null
      ) : (
        <div className="mt-2 space-y-1.5">
          {item.answer ? (
            <p className="whitespace-pre-wrap rounded-lg bg-muted/50 px-3 py-2 text-sm leading-relaxed text-foreground">
              {shownAnswer}
            </p>
          ) : null}
          {longAnswer ? (
            <button type="button" onClick={() => setExpanded((v) => !v)} className="text-xs font-medium text-primary hover:underline">
              {expanded ? "Show less" : "Show full answer"}
            </button>
          ) : null}
          {isHttpUrl(item.url) || isHttpUrl(item.secondaryUrl) ? (
            <div className="flex flex-wrap gap-3 pt-1 text-xs">
              {isHttpUrl(item.url) ? (
                <a href={item.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-primary hover:underline">
                  Submission link <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : null}
              {isHttpUrl(item.secondaryUrl) ? (
                <a href={item.secondaryUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-primary hover:underline">
                  Live site <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {item.feedback ? (
        <p className="mt-2.5 whitespace-pre-wrap rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs leading-relaxed text-foreground">
          <span className="font-semibold">Feedback: </span>
          {item.feedback}
        </p>
      ) : null}

      {href ? (
        <div className="mt-3 flex items-center text-xs">
          <a href={href} className="text-muted-foreground hover:text-foreground hover:underline">
            {item.labSlug ? "Open lab" : "Open in chapter"} &rarr;
          </a>
        </div>
      ) : null}
    </li>
  );
}

export type TimelineRow =
  | { rowType: "highlight"; sortAt: string; highlight: UserHighlightView }
  | { rowType: "solved"; sortAt: string; item: NotebookSolvedItem };

const TYPE_RANK: Record<"highlight" | NotebookItemKind, number> = {
  highlight: 0,
  heading_note: 1,
  learning_log: 2,
  code: 3,
  open_question: 4,
  ai_interview: 5,
  capstone: 6,
  shell_lab: 7,
};

function rowMeta(row: TimelineRow) {
  if (row.rowType === "highlight") {
    const h = row.highlight;
    return {
      isLab: false,
      courseTitle: h.courseTitle,
      moduleOrder: h.moduleOrder ?? -1,
      chapterOrder: h.chapterOrder ?? Number.MAX_SAFE_INTEGER,
      chapterTitle: h.chapterTitle,
      tier: 0,
      subRank: 0,
      blockOrder: Number.MAX_SAFE_INTEGER,
      labPosition: Number.MAX_SAFE_INTEGER,
      typeKey: "highlight" as const,
      title: h.quote,
      sortAt: row.sortAt,
    };
  }
  const s = row.item;
  const isLab = s.kind === "shell_lab" || s.courseSlug === "__shell-labs__";
  const isNote = s.kind === "heading_note";
  const isLog = s.kind === "learning_log";
  return {
    isLab,
    courseTitle: s.courseTitle,
    moduleOrder: s.moduleOrder ?? -1,
    chapterOrder: s.chapterOrder ?? Number.MAX_SAFE_INTEGER,
    chapterTitle: s.chapterTitle ?? "",
    tier: isNote ? 0 : isLog ? 2 : 1,
    subRank: isNote ? 1 : 0,
    blockOrder: s.blockOrder ?? Number.MAX_SAFE_INTEGER,
    labPosition: s.labPosition ?? Number.MAX_SAFE_INTEGER,
    typeKey: s.kind,
    title: s.title,
    sortAt: row.sortAt,
  };
}

/** Sorts unified notebook timeline rows without mutating the input array. */
export function sortNotebookRows(rows: TimelineRow[], sort: NotebookSort): TimelineRow[] {
  const out = [...rows];
  if (sort === "newest") {
    return out.sort((a, b) => b.sortAt.localeCompare(a.sortAt));
  }
  if (sort === "oldest") {
    return out.sort((a, b) => a.sortAt.localeCompare(b.sortAt));
  }
  if (sort === "type") {
    return out.sort((a, b) => {
      const ma = rowMeta(a);
      const mb = rowMeta(b);
      return TYPE_RANK[ma.typeKey] - TYPE_RANK[mb.typeKey] || mb.sortAt.localeCompare(ma.sortAt);
    });
  }
  return out.sort((a, b) => {
    const ma = rowMeta(a);
    const mb = rowMeta(b);
    if (ma.isLab !== mb.isLab) return Number(ma.isLab) - Number(mb.isLab);
    if (ma.isLab) {
      return ma.labPosition - mb.labPosition || ma.title.localeCompare(mb.title);
    }
    return (
      ma.courseTitle.localeCompare(mb.courseTitle) ||
      ma.moduleOrder - mb.moduleOrder ||
      ma.chapterOrder - mb.chapterOrder ||
      ma.chapterTitle.localeCompare(mb.chapterTitle) ||
      ma.tier - mb.tier ||
      (ma.tier === 0
        ? ma.subRank - mb.subRank || ma.sortAt.localeCompare(mb.sortAt)
        : ma.tier === 1
          ? ma.blockOrder - mb.blockOrder || ma.sortAt.localeCompare(mb.sortAt)
          : ma.sortAt.localeCompare(mb.sortAt))
    );
  });
}

function rowGroup(row: TimelineRow): { key: string; label: string } {
  if (row.rowType === "highlight") {
    return {
      key: `${row.highlight.courseSlug}::${row.highlight.chapterId}`,
      label: `${row.highlight.courseTitle} \u203a ${row.highlight.chapterTitle}`,
    };
  }
  const s = row.item;
  if (s.kind === "shell_lab" || !s.chapterId || !s.chapterTitle) {
    return { key: "__labs__", label: s.courseTitle || "Shell Labs" };
  }
  return {
    key: `${s.courseSlug ?? "__other__"}::${s.chapterId}`,
    label: `${s.courseTitle} \u203a ${s.chapterTitle}`,
  };
}

export function HighlightsLibraryView({
  initial,
  solvedWork = [],
  store,
  notify,
  chapterHref,
  solvedChapterHref,
  labHref,
  onOpenChapter,
  className = "h-[calc(100dvh-4rem)]",
}: HighlightsLibraryViewProps) {
  const [items, setItems] = useState<UserHighlightView[]>(initial);
  const [activeTab, setActiveTab] = useState<NotebookFilterTab>("all");
  const [sort, setSort] = useState<NotebookSort>("newest");
  const [selectedCourse, setSelectedCourse] = useState<string | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [colorFilter, setColorFilter] = useState<HighlightColor | "ALL">("ALL");
  const [notesOnly, setNotesOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);

  const hasSolvedWork = solvedWork.length > 0;
  const totalCount = items.length + solvedWork.length;

  const tabCounts = useMemo(() => {
    const counts: Record<NotebookFilterTab, number> = {
      all: totalCount,
      highlights: items.length,
      code: 0,
      written: 0,
      labs: 0,
    };
    for (const item of solvedWork) {
      counts[tabForKind(item.kind)]++;
    }
    return counts;
  }, [items.length, solvedWork, totalCount]);

  // Tab-scoped items drive course & chapter counts cleanly.
  const tabHighlights = useMemo(
    () => (activeTab === "all" || activeTab === "highlights" ? items : []),
    [activeTab, items],
  );
  const tabSolved = useMemo(
    () => (activeTab === "all" ? solvedWork : solvedWork.filter((s) => tabForKind(s.kind) === activeTab)),
    [activeTab, solvedWork],
  );

  // Group by course slug and chapter id: two courses (or chapters) can share a title.
  const courses = useMemo(() => {
    const map = new Map<string, { slug: string; title: string; count: number }>();
    for (const h of tabHighlights) {
      const entry = map.get(h.courseSlug) ?? { slug: h.courseSlug, title: h.courseTitle, count: 0 };
      entry.count++;
      map.set(h.courseSlug, entry);
    }
    for (const s of tabSolved) {
      const slug = s.courseSlug ?? "__other__";
      const entry = map.get(slug) ?? { slug, title: s.courseTitle, count: 0 };
      entry.count++;
      map.set(slug, entry);
    }
    return [...map.values()].sort((a, b) => a.title.localeCompare(b.title));
  }, [tabHighlights, tabSolved]);

  const chapters = useMemo(() => {
    const filteredH = selectedCourse ? tabHighlights.filter((h) => h.courseSlug === selectedCourse) : tabHighlights;
    const filteredS = selectedCourse ? tabSolved.filter((s) => (s.courseSlug ?? "__other__") === selectedCourse) : tabSolved;
    const map = new Map<
      string,
      { id: string; title: string; courseTitle: string; moduleOrder: number | null; chapterOrder: number | null; count: number }
    >();
    for (const h of filteredH) {
      const entry = map.get(h.chapterId) ?? {
        id: h.chapterId,
        title: h.chapterTitle,
        courseTitle: h.courseTitle,
        moduleOrder: h.moduleOrder ?? null,
        chapterOrder: h.chapterOrder ?? null,
        count: 0,
      };
      if (entry.moduleOrder === null && h.moduleOrder != null) entry.moduleOrder = h.moduleOrder;
      if (entry.chapterOrder === null && h.chapterOrder != null) entry.chapterOrder = h.chapterOrder;
      entry.count++;
      map.set(h.chapterId, entry);
    }
    for (const s of filteredS) {
      if (!s.chapterId || !s.chapterTitle) continue;
      const entry = map.get(s.chapterId) ?? {
        id: s.chapterId,
        title: s.chapterTitle,
        courseTitle: s.courseTitle,
        moduleOrder: s.moduleOrder ?? null,
        chapterOrder: s.chapterOrder ?? null,
        count: 0,
      };
      if (entry.moduleOrder === null && s.moduleOrder != null) entry.moduleOrder = s.moduleOrder;
      if (entry.chapterOrder === null && s.chapterOrder != null) entry.chapterOrder = s.chapterOrder;
      entry.count++;
      map.set(s.chapterId, entry);
    }
    return [...map.values()].sort(
      (a, b) =>
        a.courseTitle.localeCompare(b.courseTitle) ||
        (a.moduleOrder ?? -1) - (b.moduleOrder ?? -1) ||
        (a.chapterOrder ?? Number.MAX_SAFE_INTEGER) - (b.chapterOrder ?? Number.MAX_SAFE_INTEGER) ||
        a.title.localeCompare(b.title),
    );
  }, [tabHighlights, tabSolved, selectedCourse]);

  const trimmedQuery = query.trim();

  const visibleHighlights = useMemo(() => {
    let out = tabHighlights;
    if (selectedCourse) out = out.filter((h) => h.courseSlug === selectedCourse);
    if (selectedChapter) out = out.filter((h) => h.chapterId === selectedChapter);
    if (colorFilter !== "ALL") out = out.filter((h) => h.color === colorFilter);
    if (notesOnly) out = out.filter((h) => h.note);
    return out.filter((h) => matchesHighlight(h, trimmedQuery));
  }, [tabHighlights, selectedCourse, selectedChapter, colorFilter, notesOnly, trimmedQuery]);

  const visibleSolved = useMemo(() => {
    if (colorFilter !== "ALL") return [];
    let out = tabSolved;
    if (notesOnly) out = out.filter((s) => NOTE_KINDS.has(s.kind));
    if (selectedCourse) out = out.filter((s) => (s.courseSlug ?? "__other__") === selectedCourse);
    if (selectedChapter) out = out.filter((s) => s.chapterId === selectedChapter);
    return out.filter((s) => matchesSolved(s, trimmedQuery));
  }, [tabSolved, colorFilter, notesOnly, selectedCourse, selectedChapter, trimmedQuery]);

  const timeline = useMemo<TimelineRow[]>(() => {
    const merged: TimelineRow[] = [
      ...visibleHighlights.map((highlight) => ({
        rowType: "highlight" as const,
        sortAt: highlight.createdAt ?? highlight.updatedAt ?? "",
        highlight,
      })),
      ...visibleSolved.map((item) => ({
        rowType: "solved" as const,
        sortAt: item.updatedAt,
        item,
      })),
    ];
    return sortNotebookRows(merged, sort);
  }, [visibleHighlights, visibleSolved, sort]);

  const noteCount = items.filter((h) => h.note).length;
  const visibleTotal = visibleHighlights.length + visibleSolved.length;
  const filtering = Boolean(activeTab !== "all" || selectedCourse || selectedChapter || colorFilter !== "ALL" || notesOnly || trimmedQuery);
  const showHighlightSubfilters = activeTab === "all" || activeTab === "highlights";

  useEffect(() => {
    if (editingId) editRef.current?.focus();
  }, [editingId]);

  function selectTab(next: NotebookFilterTab) {
    setActiveTab(next);
    setSelectedChapter(null);
    if (next !== "all" && next !== "highlights") {
      setColorFilter("ALL");
      setNotesOnly(false);
    }
  }

  function selectCourse(slug: string | null) {
    setSelectedCourse(slug);
    setSelectedChapter(null);
  }

  function clearFilters() {
    setActiveTab("all");
    setSelectedCourse(null);
    setSelectedChapter(null);
    setColorFilter("ALL");
    setNotesOnly(false);
    setQuery("");
  }

  function startEdit(h: UserHighlightView) {
    setConfirmId(null);
    setEditingId(h.id);
    setDraft(h.note ?? "");
  }

  async function saveNote(h: UserHighlightView) {
    setBusyId(h.id);
    const res = await store.update(h.id, { note: draft.trim() || null });
    setBusyId(null);
    if (!res.ok) {
      notify(res.error || "Could not save the note.", "error");
      return;
    }
    setItems((prev) => prev.map((x) => (x.id === h.id ? { ...x, note: res.data.note, color: res.data.color } : x)));
    setEditingId(null);
  }

  async function remove(h: UserHighlightView) {
    setBusyId(h.id);
    const res = await store.remove(h.id);
    setBusyId(null);
    if (!res.ok) {
      notify(res.error || "Could not delete the highlight.", "error");
      return;
    }
    setItems((prev) => prev.filter((x) => x.id !== h.id));
    setConfirmId(null);
  }

  function exportMarkdown() {
    const orderedHighlights: UserHighlightView[] = [];
    const orderedSolved: NotebookSolvedItem[] = [];
    for (const row of timeline) {
      if (row.rowType === "highlight") orderedHighlights.push(row.highlight);
      else orderedSolved.push(row.item);
    }
    const content =
      orderedSolved.length > 0
        ? notebookToMarkdown(orderedHighlights, orderedSolved)
        : highlightsToMarkdown(orderedHighlights);
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = orderedSolved.length > 0 ? "study-notes.md" : "highlights.md";
    a.click();
    URL.revokeObjectURL(url);
  }

  const paneButton = (active: boolean) =>
    cn("flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm", active ? "bg-accent font-medium" : "hover:bg-muted");

  const selectedCourseCount = selectedCourse
    ? courses.find((c) => c.slug === selectedCourse)?.count ?? 0
    : tabHighlights.length + tabSolved.length;

  return (
    <div className={cn("flex overflow-hidden", className)}>
      {/* Left: courses */}
      <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-border bg-card/40 p-2 md:block" aria-label="Courses">
        <p className="px-2 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Courses</p>
        <button type="button" onClick={() => selectCourse(null)} className={paneButton(selectedCourse === null)}>
          All courses
          <span className="ml-auto text-xs text-muted-foreground">{tabHighlights.length + tabSolved.length}</span>
        </button>
        {courses.map((c) => (
          <button key={c.slug} type="button" onClick={() => selectCourse(c.slug)} className={paneButton(selectedCourse === c.slug)}>
            <span className="truncate">{c.title}</span>
            <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">{c.count}</span>
          </button>
        ))}
      </aside>

      {/* Middle: chapters */}
      <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-border bg-card/20 p-2 md:block" aria-label="Chapters">
        <p className="px-2 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Chapters</p>
        <button type="button" onClick={() => setSelectedChapter(null)} className={paneButton(selectedChapter === null)}>
          All chapters
          <span className="ml-auto text-xs text-muted-foreground">{selectedCourseCount}</span>
        </button>
        {chapters.map((ch) => (
          <button key={ch.id} type="button" onClick={() => setSelectedChapter(ch.id)} className={paneButton(selectedChapter === ch.id)}>
            <span className="truncate" title={`${ch.courseTitle}: ${ch.title}`}>
              {ch.title}
            </span>
            <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">{ch.count}</span>
          </button>
        ))}
      </aside>

      {/* Right: highlights, notes, and solved work */}
      <section aria-label="Highlights and notes" className="min-w-0 flex-1 overflow-y-auto p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold">My highlights and notes</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {totalCount === 0
                ? "Highlights, notes, code solutions and written answers you save across courses appear here."
                : [
                    `${items.length} highlight${items.length === 1 ? "" : "s"}`,
                    `${noteCount} with note${noteCount === 1 ? "" : "s"}`,
                    ...(hasSolvedWork ? [`${solvedWork.length} solved item${solvedWork.length === 1 ? "" : "s"}`] : []),
                  ].join(" · ")}
            </p>
          </div>
          <button
            type="button"
            onClick={exportMarkdown}
            disabled={visibleTotal === 0}
            className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50"
          >
            <Download className="size-4" aria-hidden /> Export {filtering ? "these" : "all"}
          </button>
        </div>

        {hasSolvedWork ? (
          <div className="mt-4 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter by item type">
            {TABS.filter((tab) => tab.id === "all" || tabCounts[tab.id] > 0).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectTab(tab.id)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors",
                    active ? "bg-foreground text-background" : "border border-border hover:bg-muted",
                  )}
                >
                  <span>{tab.label}</span>
                  <span className={cn("tabular-nums", active ? "text-background/75" : "text-muted-foreground")}>
                    {tabCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="relative min-w-[12rem] flex-1">
            <span className="sr-only">Search highlights, notes, and solved work</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={hasSolvedWork ? "Search highlights, notes, and solved work" : "Search highlights and notes"}
              className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
            />
          </label>
          {totalCount > 0 ? (
            <select
              aria-label="Sort notes"
              value={sort}
              onChange={(event) => setSort(event.target.value as NotebookSort)}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="course">Course order</option>
              <option value="type">By type</option>
            </select>
          ) : null}
          {showHighlightSubfilters ? (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by colour">
              <button
                type="button"
                onClick={() => setColorFilter("ALL")}
                aria-pressed={colorFilter === "ALL"}
                className={cn("h-8 rounded-full px-3 text-xs", colorFilter === "ALL" ? "bg-foreground text-background" : "border border-border hover:bg-muted")}
              >
                All colours
              </button>
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColorFilter(colorFilter === c ? "ALL" : c)}
                  aria-pressed={colorFilter === c}
                  aria-label={`${HIGHLIGHT_COLOR_LABEL[c]} only`}
                  title={`${HIGHLIGHT_COLOR_LABEL[c]} only`}
                  className={cn(
                    "grid size-8 place-items-center rounded-full border border-border hover:bg-muted",
                    colorFilter === c && "ring-2 ring-foreground ring-offset-1 ring-offset-background",
                  )}
                >
                  <span className={cn("size-4 rounded-full", HIGHLIGHT_DOT_CLASS[c])} />
                </button>
              ))}
              <button
                type="button"
                onClick={() => setNotesOnly((value) => !value)}
                aria-pressed={notesOnly}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs",
                  notesOnly ? "bg-foreground text-background" : "border border-border hover:bg-muted",
                )}
              >
                <NotebookPen className="size-3.5" aria-hidden /> With notes
              </button>
            </div>
          ) : null}
        </div>

        {/* The course and chapter lists are hidden on small windows, so offer them as menus. */}
        <div className="mt-3 grid grid-cols-2 gap-2 md:hidden">
          <select
            aria-label="Filter by course"
            value={selectedCourse ?? ""}
            onChange={(event) => selectCourse(event.target.value || null)}
            className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm"
          >
            <option value="">All courses</option>
            {courses.map((course) => (
              <option key={course.slug} value={course.slug}>
                {course.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by chapter"
            value={selectedChapter ?? ""}
            onChange={(event) => setSelectedChapter(event.target.value || null)}
            className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm"
          >
            <option value="">All chapters</option>
            {chapters.map((chapter) => (
              <option key={chapter.id} value={chapter.id}>
                {selectedCourse ? chapter.title : `${chapter.title} (${chapter.courseTitle})`}
              </option>
            ))}
          </select>
        </div>

        {filtering && totalCount > 0 ? (
          <p className="mt-3 text-xs text-muted-foreground" role="status">
            Showing {visibleTotal} of {totalCount}.{" "}
            <button type="button" onClick={clearFilters} className="font-medium text-foreground hover:underline">
              Clear filters
            </button>
          </p>
        ) : null}

        {visibleTotal === 0 ? (
          <div className="mt-10 text-center">
            <Highlighter className="mx-auto size-7 text-muted-foreground" aria-hidden />
            <p className="mt-2 text-sm font-medium">{totalCount === 0 ? "No highlights or notes yet" : "Nothing matches"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {totalCount === 0
                ? "Highlight text, write margin notes, or solve exercises in a lesson to build your study notebook."
                : "Try different words, or clear the filters."}
            </p>
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {(() => {
              const showChapterHeaders = sort === "course" && (selectedCourse === null || selectedChapter === null);
              let prevGroupKey: string | null = null;
              return timeline.flatMap((row) => {
                const group = showChapterHeaders ? rowGroup(row) : null;
                const header =
                  group && group.key !== prevGroupKey ? (
                    <li
                      key={`hdr:${group.key}`}
                      className="pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:pt-0"
                    >
                      {group.label}
                    </li>
                  ) : null;
                if (group) prevGroupKey = group.key;

                const showCardBreadcrumb = !showChapterHeaders && (selectedCourse === null || selectedChapter === null);

                if (row.rowType === "solved") {
                  const card = (
                    <SolvedWorkCard
                      key={row.item.id}
                      item={row.item}
                      showBreadcrumb={showCardBreadcrumb}
                      chapterHref={solvedChapterHref}
                      labHref={labHref}
                    />
                  );
                  return header ? [header, card] : [card];
                }
                const h = row.highlight;
                const editing = editingId === h.id;
                const card = (
                  <li key={h.id} className="rounded-xl border border-border p-3.5">
                    {showCardBreadcrumb && (
                      <p className="text-xs text-muted-foreground">
                        {h.courseTitle} &rsaquo; {h.chapterTitle}
                      </p>
                    )}
                  <blockquote className={cn("mt-1.5 border-l-4 pl-3 text-sm leading-relaxed", HIGHLIGHT_BAR_CLASS[h.color])}>
                    {h.quote}
                  </blockquote>

                  {editing ? (
                    <div className="mt-3">
                      <textarea
                        ref={editRef}
                        aria-label="Note"
                        value={draft}
                        maxLength={HIGHLIGHT_NOTE_MAX}
                        rows={3}
                        placeholder="Write what you want to remember"
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            event.stopPropagation();
                            setEditingId(null);
                          } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                            event.preventDefault();
                            void saveNote(h);
                          }
                        }}
                        className="block min-h-[5.5rem] w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                      />
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === h.id}
                          onClick={() => void saveNote(h)}
                          className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-50"
                        >
                          {busyId === h.id ? "Saving…" : "Save note"}
                        </button>
                        <button type="button" onClick={() => setEditingId(null)} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-muted">
                          Cancel
                        </button>
                        <span className="ml-auto hidden text-xs text-muted-foreground sm:inline">Ctrl+Enter to save, Esc to cancel</span>
                      </div>
                    </div>
                  ) : h.note ? (
                    <p className="mt-3 whitespace-pre-wrap rounded-lg bg-muted/50 px-3 py-2 text-sm leading-relaxed">{h.note}</p>
                  ) : null}

                  {!editing ? (
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                      <button type="button" onClick={() => startEdit(h)} className="inline-flex items-center gap-1.5 font-medium text-foreground hover:underline">
                        <NotebookPen className="size-3.5" aria-hidden />
                        {h.note ? "Edit note" : "Add note"}
                      </button>
                      {chapterHref ? (
                        <a href={chapterHref(h)} className="text-muted-foreground hover:text-foreground hover:underline">
                          Open in chapter &rarr;
                        </a>
                      ) : onOpenChapter ? (
                        <button type="button" onClick={() => onOpenChapter(h)} className="text-muted-foreground hover:text-foreground hover:underline">
                          Open in chapter &rarr;
                        </button>
                      ) : null}
                      <span className="flex-1" />
                      {confirmId === h.id ? (
                        <span className="inline-flex items-center gap-2">
                          <span>Delete{h.note ? " with its note" : ""}?</span>
                          <button type="button" disabled={busyId === h.id} onClick={() => void remove(h)} className="font-medium text-destructive hover:underline">
                            Delete
                          </button>
                          <button type="button" onClick={() => setConfirmId(null)} className="text-muted-foreground hover:text-foreground">
                            Keep
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmId(h.id)}
                          className="inline-flex items-center gap-1 text-muted-foreground hover:text-destructive"
                          aria-label="Delete highlight"
                        >
                          <Trash2 className="size-3.5" aria-hidden /> Delete
                        </button>
                      )}
                    </div>
                  ) : null}
                  </li>
                );
                return header ? [header, card] : [card];
              });
            })()}
          </ul>
        )}
      </section>
    </div>
  );
}
