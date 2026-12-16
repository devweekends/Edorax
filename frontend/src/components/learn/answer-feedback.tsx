"use client";

import { useId, useState } from "react";
import { Loader2, ThumbsDown, ThumbsUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ChapterAsk } from "@/lib/use-chapter-ask";
import { FEEDBACK_COMMENT_MAX, FEEDBACK_REASONS, FEEDBACK_REASON_LABELS, type FeedbackReason } from "@/shared/api/ai-quality";
import { cn } from "@/lib/utils";

/**
 * Optional feedback on one answer. Nothing here is required: the learner can ignore it, ask the next question,
 * or tap a rating and stop. A rating is sent the moment it is tapped; the reasons and note are a second,
 * optional step that replaces the first send. Render it with `key={questionId}` so it starts fresh for each answer.
 */
export function AnswerFeedback({ chapter }: { chapter: Pick<ChapterAsk, "feedback" | "sendFeedback"> }) {
  const { feedback, sendFeedback } = chapter;
  const ids = useId();
  const [reasons, setReasons] = useState<FeedbackReason[]>([]);
  const [comment, setComment] = useState("");
  const [detailsSent, setDetailsSent] = useState(false);

  const sending = feedback.status === "sending";
  const notHelpful = feedback.rating === "NOT_HELPFUL";
  const showDetails = notHelpful && feedback.status !== "idle" && !detailsSent;

  function toggle(reason: FeedbackReason) {
    setReasons((current) => (current.includes(reason) ? current.filter((item) => item !== reason) : [...current, reason]));
  }

  const rate = (rating: "HELPFUL" | "NOT_HELPFUL") => {
    setDetailsSent(false);
    void sendFeedback({ rating });
  };

  return (
    <div className="space-y-3 border-t border-border pt-3">
      <div role="group" aria-label="Was this answer helpful?" className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] text-muted-foreground">Was this helpful?</span>
        <Button type="button" variant="ghost" size="sm" disabled={sending} aria-pressed={feedback.rating === "HELPFUL"} onClick={() => rate("HELPFUL")}>
          <ThumbsUp aria-hidden className={cn(feedback.rating === "HELPFUL" && "fill-current")} />
          Helpful
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={sending} aria-pressed={notHelpful} onClick={() => rate("NOT_HELPFUL")}>
          <ThumbsDown aria-hidden className={cn(notHelpful && "fill-current")} />
          Not helpful
        </Button>
        {sending ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
      </div>

      {showDetails ? (
        <div className="space-y-3">
          <p id={`${ids}-what`} className="text-[13px] text-muted-foreground">
            What was wrong? You can skip this.
          </p>
          <div role="group" aria-labelledby={`${ids}-what`} className="flex flex-wrap gap-2">
            {FEEDBACK_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                aria-pressed={reasons.includes(reason)}
                onClick={() => toggle(reason)}
                className={cn(
                  "min-h-11 rounded-full border px-4 py-2 text-sm outline-none transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-yellow",
                  reasons.includes(reason)
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-secondary text-secondary-foreground hover:bg-accent"
                )}
              >
                {FEEDBACK_REASON_LABELS[reason]}
              </button>
            ))}
          </div>
          <label htmlFor={`${ids}-comment`} className="sr-only">
            Anything else about this answer (optional)
          </label>
          <Textarea
            id={`${ids}-comment`}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            maxLength={FEEDBACK_COMMENT_MAX}
            rows={2}
            placeholder="Anything else? (optional)"
          />
          <Button
            type="button"
            size="sm"
            disabled={sending || (reasons.length === 0 && comment.trim().length === 0)}
            onClick={() => {
              setDetailsSent(true);
              void sendFeedback({ rating: "NOT_HELPFUL", reasons, ...(comment.trim() ? { comment: comment.trim() } : {}) });
            }}
          >
            Send details
          </Button>
        </div>
      ) : null}

      <p role="status" aria-live="polite" className={cn("text-[13px]", feedback.status === "error" ? "text-destructive" : "text-muted-foreground")}>
        {feedback.status === "sent" ? "Thanks, that helps improve the answers." : null}
        {feedback.status === "error" ? "We could not send that. You can try again." : null}
      </p>
    </div>
  );
}
