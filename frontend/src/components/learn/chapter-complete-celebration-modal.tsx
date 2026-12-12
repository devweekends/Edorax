"use client";

import { cn } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Award, CheckCircle2, PartyPopper, X } from "lucide-react";
import { firePartyPopper } from "@/lib/party-popper";
import { Button, buttonVariants } from "@/components/ui/button";
import { Progress, ProgressLabel } from "@/components/ui/progress";
import { apiFetch } from "@/lib/api-client";
import type { MyCertificateState } from "@/shared/lib/certificates";
import type { MyCourseRatingState } from "@/shared/api/course-ratings";
import { CourseReviewForm } from "@/components/learn/course-review-form";

/**
 * The certificate button. The certificate is created in the background right after the last
 * chapter, so this asks until it exists. It lives in its own component, rendered only while the
 * dialog is open, so every opening starts fresh.
 */
export function CertificateAction({ courseSlug }: { courseSlug: string }) {
  const [certificateCode, setCertificateCode] = useState<string | null>(null);
  const [certificateChecked, setCertificateChecked] = useState(false);
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    let tries = 0;
    const check = () => {
      apiFetch<MyCertificateState>(`/api/v1/courses/${encodeURIComponent(courseSlug)}/certificate`)
        .then((state) => {
          if (!live) return;
          if (state.certificate) {
            setCertificateCode(state.certificate.code);
            setCertificateChecked(true);
          } else if (state.eligibility.offered && state.eligibility.eligible && ++tries < 8) {
            timer = window.setTimeout(check, 1500);
          } else {
            setCertificateChecked(true);
          }
        })
        .catch(() => live && setCertificateChecked(true));
    };
    check();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [courseSlug]);

  if (certificateCode) {
    return (
      <Link href={`/verify/${certificateCode}`} className={buttonVariants({ className: "min-h-11" })}>
        <Award aria-hidden /> View your certificate
      </Link>
    );
  }
  return certificateChecked ? null : <Button type="button" disabled className="min-h-11">Preparing your certificate...</Button>;
}

export function ChapterCompleteCelebrationModal({
  open,
  onClose,
  courseSlug,
  recap,
  courseCompleted,
  courseTotal,
  nextHref,
  nextTitle,
}: {
  open: boolean;
  onClose: () => void;
  courseSlug?: string;
  recap?: { checks: string; open: string; next: string };
  /** Confirmed total, including the chapter just completed. */
  courseCompleted: number;
  courseTotal: number;
  nextHref?: string;
  nextTitle?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const completed = Math.min(courseTotal, Math.max(0, courseCompleted));
  const percent = courseTotal > 0 ? Math.round((completed / courseTotal) * 100) : 0;
  const courseComplete = courseTotal > 0 && completed === courseTotal;
  const router = useRouter();

  // Finishing the last chapter does not complete the course until a valid review is saved, so ask
  // the server (the authority) before announcing completion.
  const [review, setReview] = useState<
    { status: "checking" } | { status: "required"; rating: MyCourseRatingState["rating"] } | { status: "done" } | { status: "error" }
  >({ status: "checking" });
  useEffect(() => {
    if (!open || !courseComplete || !courseSlug) return;
    let live = true;
    setReview({ status: "checking" });
    apiFetch<MyCourseRatingState>(`/api/v1/courses/${encodeURIComponent(courseSlug)}/rating`)
      .then((state) => {
        if (live) setReview(state.reviewRequired ? { status: "required", rating: state.rating } : { status: "done" });
      })
      .catch(() => live && setReview({ status: "error" }));
    return () => {
      live = false;
    };
  }, [open, courseComplete, courseSlug]);
  const courseDone = courseComplete && (!courseSlug || review.status === "done");
  const reviewPending = courseComplete && !courseDone;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return () => { if (dialog.open) dialog.close(); };
  }, [open]);

  // Finishing the whole course gets a party popper once each time the dialog opens.
  useEffect(() => {
    if (open && courseDone) firePartyPopper();
  }, [open, courseDone]);

  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]");
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      aria-labelledby="chapter-complete-title"
      aria-describedby="chapter-complete-description"
      className={cn("fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-border bg-card p-5 text-card-foreground backdrop:bg-foreground/30 sm:p-6", courseComplete ? "max-w-xl sm:p-8" : "max-w-md")}
    >
      {open ? <>
        <div className="flex items-start justify-between gap-4">
          <div className="flex size-12 items-center justify-center rounded-full bg-muted text-primary motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-200">
            {courseDone ? <PartyPopper className="size-7" aria-hidden /> : <CheckCircle2 className="size-7" aria-hidden />}
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close celebration" className="size-11">
            <X className="size-5" aria-hidden />
          </Button>
        </div>
        <p className="mt-4 text-sm font-medium text-muted-foreground">Progress saved</p>
        <h2 id="chapter-complete-title" className="mt-1 text-2xl font-semibold tracking-tight">
          {courseDone ? "You completed the course" : reviewPending ? "One last step: review the course" : "You finished this chapter"}
        </h2>
        <p id="chapter-complete-description" className="mt-3 text-sm leading-6 text-muted-foreground">
          {courseDone
            ? "Your time and effort brought you here. You can return to any chapter to review what you have learned."
            : reviewPending
              ? "You finished every chapter. Add a star rating and a short written review to complete the course. All lessons stay open."
              : "You made time to learn, and it adds up. Continue when you are ready, or take a break here."}
        </p>
        {reviewPending ? (
          <div className="mt-4">
            {review.status === "required" && courseSlug ? (
              <CourseReviewForm
                courseSlug={courseSlug}
                initialRating={review.rating?.rating ?? 0}
                initialReview={review.rating?.review ?? ""}
                submitLabel="Submit review & complete course"
                onSaved={() => {
                  setReview({ status: "done" });
                  router.refresh();
                }}
              />
            ) : review.status === "error" && courseSlug ? (
              <p role="alert" className="text-sm text-destructive">
                We could not check your review status.{" "}
                <Link href={`/courses/${courseSlug}`} className="font-semibold underline">Open the course page</Link> to finish.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Checking your review status…</p>
            )}
          </div>
        ) : null}
        {recap ? (
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-muted-foreground">
            <li>{recap.checks}</li>
            <li>{recap.open}</li>
            <li>{recap.next}</li>
          </ul>
        ) : null}
        {courseTotal > 0 ? (
          <div className="mt-5 rounded-xl border border-border bg-muted/30 p-4">
            <Progress value={percent} className="gap-3 [&_[data-slot=progress-track]]:h-2 [&_[data-slot=progress-indicator]]:duration-200 motion-reduce:[&_[data-slot=progress-indicator]]:transition-none">
              <ProgressLabel className="text-sm">Course progress</ProgressLabel>
              <span className="ml-auto text-sm font-semibold tabular-nums">{completed} of {courseTotal}</span>
            </Progress>
            <p className="mt-2 text-xs text-muted-foreground">{percent}% complete</p>
          </div>
        ) : null}

        <div className="mt-5 flex flex-col gap-2">
          {courseDone && courseSlug ? <CertificateAction courseSlug={courseSlug} /> : null}
          {courseDone ? (
            <Link href="/my-courses" className={buttonVariants({ variant: courseSlug ? "outline" : "default", className: "min-h-11" })}>View my courses <ArrowRight aria-hidden /></Link>
          ) : nextHref && !courseComplete ? (
            <Link href={nextHref} className={cn(buttonVariants(), "h-auto min-h-11 whitespace-normal py-3 text-center")}>
              {nextTitle ? `Continue to ${nextTitle}` : "Continue to the next chapter"}
              <ArrowRight className="shrink-0" aria-hidden />
            </Link>
          ) : null}
          {courseDone ? null : (
            <Button type="button" variant="outline" onClick={onClose} className="min-h-11">
              {reviewPending ? "Finish later" : nextHref ? "Pause here" : "Back to lesson"}
            </Button>
          )}
        </div>
      </> : null}
    </dialog>
  );
}
