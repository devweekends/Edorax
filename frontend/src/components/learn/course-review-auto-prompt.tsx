"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, PartyPopper, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { firePartyPopper } from "@/lib/party-popper";
import { Button, buttonVariants } from "@/components/ui/button";
import { CourseReviewForm } from "@/components/learn/course-review-form";
import { CertificateAction } from "@/components/learn/chapter-complete-celebration-modal";
import type { MyCourseRatingState } from "@/shared/api/course-ratings";

// Once the last lesson of a course is done, the course still needs a review before it completes.
// This opens that review as soon as the reader shows every lesson complete, however the last one
// was finished (the mark-complete button, a quiz, a reflection), and once per browser session per
// course so closing it does not nag. The overview page and dashboard keep the review reachable.

const promptKey = (courseSlug: string) => `buildment:course-review-prompt:${courseSlug}`;

function promptAlreadyHandled(courseSlug: string): boolean {
  try {
    return window.sessionStorage.getItem(promptKey(courseSlug)) === "1";
  } catch {
    return false;
  }
}

/** Record that the review has been put in front of the learner this session. */
export function markCourseReviewPromptHandled(courseSlug: string) {
  try {
    window.sessionStorage.setItem(promptKey(courseSlug), "1");
  } catch {
    // Private mode: the prompt may show again on the next page, which is harmless.
  }
}

export function CourseReviewAutoPrompt({
  courseSlug,
  courseTitle,
  courseCompleted,
  courseTotal,
}: {
  courseSlug: string;
  courseTitle: string;
  courseCompleted: number;
  courseTotal: number;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [existing, setExisting] = useState<MyCourseRatingState["rating"]>(null);
  const allLessonsDone = courseTotal > 0 && courseCompleted >= courseTotal;

  useEffect(() => {
    if (!allLessonsDone || promptAlreadyHandled(courseSlug)) return;
    let live = true;
    apiFetch<MyCourseRatingState>(`/api/v1/courses/${encodeURIComponent(courseSlug)}/rating`)
      .then((state) => {
        if (!live || !state.reviewRequired) return;
        markCourseReviewPromptHandled(courseSlug);
        setExisting(state.rating);
        setOpen(true);
      })
      // If the check fails the overview page still offers the review, so stay quiet here.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [allLessonsDone, courseSlug]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  useEffect(() => {
    if (open && saved) firePartyPopper();
  }, [open, saved]);

  return (
    <dialog
      ref={dialogRef}
      onCancel={() => setOpen(false)}
      aria-labelledby="course-review-title"
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-5 text-card-foreground backdrop:bg-foreground/30 sm:p-8"
    >
      {open ? (
        <>
          <div className="flex items-start justify-between gap-4">
            <div className="flex size-12 items-center justify-center rounded-full bg-muted text-primary">
              {saved ? <PartyPopper className="size-7" aria-hidden /> : <CheckCircle2 className="size-7" aria-hidden />}
            </div>
            <Button type="button" variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close" className="size-11">
              <X className="size-5" aria-hidden />
            </Button>
          </div>
          <h2 id="course-review-title" className="mt-4 text-2xl font-semibold tracking-tight">
            {saved ? "You completed the course" : "One last step: review the course"}
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            {saved
              ? "Thank you for your review. Your course is complete."
              : `You finished every lesson in ${courseTitle}. Add a star rating and a short written review to complete it. All lessons stay open.`}
          </p>

          {saved ? (
            <div className="mt-5 flex flex-col gap-2">
              <CertificateAction courseSlug={courseSlug} />
              <Link href="/my-courses" className={buttonVariants({ variant: "outline", className: "min-h-11" })}>
                View my courses <ArrowRight aria-hidden />
              </Link>
            </div>
          ) : (
            <div className="mt-4">
              <CourseReviewForm
                courseSlug={courseSlug}
                initialRating={existing?.rating ?? 0}
                initialReview={existing?.review ?? ""}
                submitLabel="Submit review & complete course"
                onSaved={() => {
                  setSaved(true);
                  router.refresh();
                }}
                onCancel={() => setOpen(false)}
                cancelLabel="Finish later"
              />
            </div>
          )}
        </>
      ) : null}
    </dialog>
  );
}
