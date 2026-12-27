"use client";

import { useMemo, useState } from "react";
import { Bookmark, Check, Download, GitBranch, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { diagramToNoteText, renderTutorDiagramSvg, svgToDataUrl } from "@/lib/tutor-diagram-renderer";
import type { ChapterDiagramData, ChapterDiagramKind } from "@/shared/api/chapters";
import { cn } from "@/lib/utils";

const KIND_OPTIONS: ReadonlyArray<{ id: ChapterDiagramKind; label: string }> = [
  { id: "flowchart", label: "Flow" },
  { id: "mindmap", label: "Mind Map" },
  { id: "sequence", label: "Sequence" },
  { id: "timeline", label: "Timeline" },
  { id: "comparison", label: "Compare" },
];

export function TutorDiagramCard({
  diagram,
  generating,
  error,
  disabled,
  onSwitchKind,
  onSaveNote,
  onDismiss,
}: {
  diagram: ChapterDiagramData | null;
  generating: boolean;
  error: string | null;
  disabled?: boolean;
  onSwitchKind: (kind: ChapterDiagramKind) => void;
  onSaveNote?: (diagram: ChapterDiagramData, noteText: string) => Promise<boolean>;
  onDismiss: () => void;
}) {
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const svg = useMemo(() => (diagram ? renderTutorDiagramSvg(diagram) : ""), [diagram]);
  const dataUrl = useMemo(() => (svg ? svgToDataUrl(svg) : ""), [svg]);

  if (!generating && !error && !diagram) return null;

  const handleDownload = () => {
    if (!diagram || !svg) return;
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const slug = diagram.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "diagram";
    link.download = `${slug}.svg`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSave = async () => {
    if (!diagram || !onSaveNote || saving) return;
    setSaving(true);
    try {
      const ok = await onSaveNote(diagram, diagramToNoteText(diagram));
      if (ok) {
        setSaved(true);
        window.setTimeout(() => setSaved(false), 2000);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-secondary/40 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <GitBranch className="size-3.5 shrink-0" aria-hidden />
            <span>Concept diagram</span>
            {diagram ? (
              <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                {diagram.kind}
              </span>
            ) : null}
          </div>
          {diagram ? (
            <p className="mt-1 text-sm font-semibold text-foreground">{diagram.title}</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close diagram"
          className="-m-2 grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>

      {generating ? (
        <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          <span>Sketching visual diagram...</span>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      {!generating && diagram && dataUrl ? (
        <>
          {diagram.summary ? (
            <p className="text-xs leading-relaxed text-muted-foreground">{diagram.summary}</p>
          ) : null}

          <div className="overflow-hidden rounded-md border border-border bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dataUrl} alt={diagram.title} className="block h-auto w-full" />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {KIND_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={disabled || generating || diagram.kind === opt.id}
                onClick={() => onSwitchKind(opt.id)}
                className={cn(
                  "rounded border px-2 py-0.5 text-[11px] font-medium transition-colors",
                  diagram.kind === opt.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted disabled:opacity-50"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
            <Button type="button" variant="ghost" size="sm" onClick={handleDownload}>
              <Download className="size-3.5" aria-hidden />
              Download SVG
            </Button>
            {onSaveNote ? (
              <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => void handleSave()}>
                {saved ? <Check className="size-3.5" aria-hidden /> : <Bookmark className="size-3.5" aria-hidden />}
                {saved ? "Saved" : "Save note"}
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
