"use client";

import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { usePathname } from "next/navigation";
import { CheckCircle2, Flag, X } from "lucide-react";
import { reportLessonIssue } from "@/server/actions/lesson-report";
import { cn } from "@/lib/utils";
import { ScreenshotDropZone, ScreenshotTray, useScreenshots } from "./screenshot-attach";

const CATEGORIES = [
  { value: "ERROR", label: "Incorrect information" },
  { value: "TYPO", label: "Typo or broken formatting" },
  { value: "CONFUSING", label: "Confusing explanation" },
  { value: "BROKEN_LINK", label: "Broken link" },
  { value: "SUGGESTION", label: "Improvement idea" },
  { value: "OTHER", label: "Something else" },
] as const;

type Category = (typeof CATEGORIES)[number]["value"];

export type ReportIssueHandle = {
  /** Opens the dialog with one line that says what the feedback is about. */
  openAbout: (text: string) => void;
};

export function ReportIssueDialog({
  courseId,
  chapterId,
  chapterTitle,
  variant = "icon",
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
  ref,
}: {
  courseId: string;
  chapterId: string;
  chapterTitle: string;
  /**
   * "button" is the labelled Give feedback button in the lesson top bar; "icon" is the small flag by the title;
   * "video" has no button of its own and is opened through `ref`.
   */
  variant?: "icon" | "button" | "video";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
  ref?: Ref<ReportIssueHandle>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pendingQuoteRef = useRef("");
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange]
  );
  const [category, setCategory] = useState<Category>("ERROR");
  const [body, setBody] = useState("");
  const [quote, setQuote] = useState("");
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const screenshots = useScreenshots();
  const pathname = usePathname();
  const titleId = useId();
  const isVideo = variant === "video";

  // The dialog is a native modal that outlives client-side navigation, so close it when the page changes.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
  }, [pathname]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  useImperativeHandle(ref, () => ({
    openAbout(text) {
      setCategory("SUGGESTION");
      show(text);
    },
  }));

  function show(about: string) {
    setQuote(about);
    setSubmitted(false);
    setError(null);
    screenshots.clear();
    setOpen(true);
  }

  function captureSelection() {
    pendingQuoteRef.current = window.getSelection()?.toString().trim().slice(0, 500) ?? "";
  }

  function start() {
    const selected =
      pendingQuoteRef.current || (window.getSelection()?.toString().trim().slice(0, 500) ?? "");
    pendingQuoteRef.current = "";
    show(selected);
  }

  function close() {
    if (pending) return;
    setSubmitted(false);
    setError(null);
    if (open) setOpen(false);
  }

  async function submit() {
    if (body.trim().length < 10 && screenshots.shots.length === 0) {
      setError("Please add a bit more detail (at least 10 characters), or attach a screenshot.");
      return;
    }
    if (screenshots.busy) {
      setError("Your screenshot is still uploading. Give it a moment.");
      return;
    }
    if (screenshots.shots.some((shot) => shot.status === "error")) {
      setError("One screenshot did not upload. Remove it and add it again, or send without it.");
      return;
    }
    setPending(true);
    setError(null);
    const res = await reportLessonIssue({
      courseId,
      chapterId,
      category,
      body,
      quote: quote || undefined,
      attachmentIds: screenshots.ids.length > 0 ? screenshots.ids : undefined,
    });
    setPending(false);
    if (res.ok) {
      setSubmitted(true);
      setBody("");
      setQuote("");
      screenshots.clear();
    } else {
      setError(res.error);
    }
  }

  return (
    <>
      {!hideTrigger && !isVideo ? (
        <button
        type="button"
        onMouseDown={captureSelection}
        onClick={start}
        title="Report an issue with this lesson"
        aria-label="Report an issue with this lesson"
        className={
          variant === "button"
            ? "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border-2 border-primary bg-primary/5 px-2.5 text-[15px] font-semibold text-primary transition-colors outline-none hover:bg-primary/10 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus sm:px-4"
            : "inline-flex size-8 items-center justify-center rounded-[8px] text-muted-foreground/70 transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        }
      >
        <Flag className={variant === "button" ? "size-5 shrink-0" : "size-4 shrink-0"} aria-hidden />
        {variant === "button" ? <span className="hidden sm:inline">Give feedback</span> : null}
        </button>
      ) : null}

      <dialog
        ref={dialogRef}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={close}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        className="fixed inset-0 z-50 m-0 h-full max-h-none w-full max-w-none border-0 bg-transparent p-0 backdrop:bg-foreground/40 backdrop:backdrop-blur-[2px] open:flex open:items-end open:justify-center sm:open:items-center sm:open:p-4"
        aria-labelledby={titleId}
      >
        <ScreenshotDropZone
          screenshots={screenshots}
          className="max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-[16px] border border-border bg-card p-5 text-card-foreground shadow-2xl sm:max-w-md sm:rounded-[14px]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="text-base font-semibold">
                {isVideo ? "Feedback on this video" : "Report an issue"}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">{chapterTitle}</p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="grid size-7 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          {submitted ? (
            <div className="mt-5 flex flex-col items-center gap-2.5 py-5 text-center">
              <CheckCircle2 className="size-9 text-primary" aria-hidden />
              <p className="text-sm font-medium">Thanks. Your instructor will review this.</p>
              <p className="text-xs text-muted-foreground">
                You can follow the conversation in your questions inbox.
              </p>
              <button
                type="button"
                onClick={close}
                className="mt-2 rounded-[8px] border border-border px-3.5 py-1.5 text-sm font-medium hover:bg-muted"
              >
                Close
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-foreground/85">{isVideo ? "What kind of feedback?" : "What kind of issue?"}</span>
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value as Category)}
                  className="h-9 w-full rounded-[8px] border border-border bg-background px-3 text-sm outline-none focus:border-primary"
                >
                  {CATEGORIES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              {quote && (
                <div className="rounded-[8px] border border-border bg-secondary/60 px-3 py-2 text-sm">
                  <p className="text-xs font-medium text-muted-foreground">{isVideo ? "About" : "Selected passage"}</p>
                  {isVideo ? (
                    <p className="mt-1 line-clamp-3">{quote}</p>
                  ) : (
                    <p className="mt-1 line-clamp-3 italic">&ldquo;{quote}&rdquo;</p>
                  )}
                </div>
              )}

              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-foreground/85">{isVideo ? "What should we improve?" : "What should be fixed?"} <span className="font-normal text-muted-foreground">(optional with a screenshot)</span></span>
                <textarea
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  rows={3}
                  maxLength={4000}
                  placeholder={
                    isVideo
                      ? "For example: the voice is too fast here, or the picture does not match the words."
                      : "Tell your instructor what is wrong or what would make this clearer."
                  }
                  className="w-full resize-y rounded-[8px] border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </label>

              <ScreenshotTray screenshots={screenshots} />

              {error && <p className="text-xs text-destructive">{error}</p>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={close}
                  disabled={pending}
                  className="rounded-[8px] px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submit}
                  disabled={pending || screenshots.busy}
                  className={cn(
                    "rounded-[8px] bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground",
                    (pending || screenshots.busy) && "opacity-60"
                  )}
                >
                  {pending ? "Sending…" : screenshots.busy ? "Uploading…" : isVideo ? "Send feedback" : "Send report"}
                </button>
              </div>
            </div>
          )}
        </ScreenshotDropZone>
      </dialog>
    </>
  );
}
