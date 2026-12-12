"use client";

import { useId, useRef, useState } from "react";
import { fireMiniConfetti } from "@buildment/learning-ui/components/learn/mini-confetti";
import { saveCourseRatingAction, type CourseRatingView } from "@/server/actions/course-rating";
import { RatingHappyDot, StarRatingInput } from "@/components/learn/star-rating";
import { playRatingSubmitSound } from "@/lib/rating-sound";
import { Button } from "@/components/ui/button";
import { COURSE_REVIEW_MAX, COURSE_REVIEW_MIN, courseReviewProblem } from "@/shared/api/course-ratings";

/**
 * The review form a learner must finish to complete a course: stars plus a written review.
 * The limits come from the same file the API uses, and the API checks them again, so this form
 * only explains the rules early. Submit stays off until both parts are valid.
 */
export function CourseReviewForm({
  courseSlug,
  initialRating = 0,
  initialReview = "",
  submitLabel = "Submit review",
  onSaved,
  onCancel,
  cancelLabel = "Cancel",
}: {
  courseSlug: string;
  initialRating?: number;
  initialReview?: string;
  submitLabel?: string;
  onSaved: (view: CourseRatingView) => void;
  onCancel?: () => void;
  cancelLabel?: string;
}) {
  const fieldId = useId();
  const anchorRef = useRef<HTMLDivElement>(null);
  // A ref, not state: a fast double click fires before React re-renders the disabled button.
  const submittingRef = useRef(false);
  const [rating, setRating] = useState(initialRating);
  const [review, setReview] = useState(initialReview);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reviewProblem = courseReviewProblem(review);
  const showProblem = reviewProblem !== null && (touched || review.length > 0);
  const canSubmit = rating >= 1 && reviewProblem === null && !pending;

  async function submit() {
    if (submittingRef.current) return;
    setTouched(true);
    if (rating < 1) {
      setError("Choose a star rating first.");
      return;
    }
    if (reviewProblem) return;
    submittingRef.current = true;
    setPending(true);
    setError(null);
    try {
      const res = await saveCourseRatingAction({ courseSlug, rating, review: review.trim() });
      if (res.ok) {
        playRatingSubmitSound();
        if (anchorRef.current) fireMiniConfetti(anchorRef.current);
        onSaved(res.data);
      } else {
        setError(res.error);
      }
    } catch {
      setError("We could not save your review. Check your connection and try again; your text is still here.");
    } finally {
      submittingRef.current = false;
      setPending(false);
    }
  }

  return (
    <div ref={anchorRef}>
      <div className="flex flex-col items-center rounded-[14px] border border-border bg-muted/25 px-4 py-3.5">
        <StarRatingInput value={rating} onChange={setRating} disabled={pending} size="lg" />
        {rating === 0 ? <p className="mt-1.5 text-xs text-muted-foreground">Tap a star to rate</p> : null}
      </div>

      {rating > 0 ? (
        <div className="mt-3">
          <RatingHappyDot rating={rating} size={64} compact />
        </div>
      ) : null}

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
          <label htmlFor={fieldId} className="font-medium text-foreground/80">
            Written review <span className="font-normal text-destructive">(required)</span>
          </label>
          <span className="font-mono tabular-nums" aria-live="polite">
            {review.trim().length}/{COURSE_REVIEW_MAX}
          </span>
        </div>
        <textarea
          id={fieldId}
          value={review}
          onChange={(event) => setReview(event.target.value)}
          onBlur={() => setTouched(true)}
          rows={4}
          maxLength={COURSE_REVIEW_MAX + 200}
          disabled={pending}
          aria-invalid={showProblem}
          aria-describedby={`${fieldId}-hint`}
          placeholder={`What stood out, or what could be clearer? (at least ${COURSE_REVIEW_MIN} characters)`}
          className="w-full resize-y rounded-[12px] border border-border bg-background px-3.5 py-2.5 text-sm leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary focus:ring-2 focus:ring-primary/15 aria-invalid:border-destructive"
        />
        <p
          id={`${fieldId}-hint`}
          className={showProblem ? "mt-1.5 text-xs text-destructive" : "mt-1.5 text-xs text-muted-foreground"}
        >
          {showProblem ? reviewProblem : `Minimum ${COURSE_REVIEW_MIN} characters. Your review is public on the course page.`}
        </p>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending} className="rounded-[10px]">
            {cancelLabel}
          </Button>
        ) : null}
        <Button
          type="button"
          onClick={submit}
          disabled={!canSubmit}
          className="min-h-11 min-w-40 rounded-[10px] font-semibold"
        >
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </div>
  );
}
