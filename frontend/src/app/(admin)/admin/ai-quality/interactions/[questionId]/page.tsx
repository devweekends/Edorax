import Link from "next/link";
import type { ReactNode } from "react";
import { serverApiFetchOrNotFound } from "@/lib/api-server";
import { AdminBackLink, AdminPageHeader, AdminPanel, AdminSection } from "@/components/admin/admin-ui";
import { InteractionReview } from "@/components/admin/ai-quality/interaction-review";
import { fmtMs, fmtNum, qs } from "@/components/admin/ai-quality/format";
import {
  FEEDBACK_REASON_LABELS,
  QUESTION_CATEGORY_LABELS,
  QUESTION_SIGNAL_LABELS,
  type FeedbackReason,
  type InteractionDetail,
  type QuestionCategory,
  type QuestionSignal,
} from "@/shared/api/ai-quality";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children}</dd>
    </div>
  );
}

export default async function AdminAiInteractionPage({ params }: { params: Promise<{ questionId: string }> }) {
  const { questionId } = await params;
  // Fetching this page records that an administrator opened the text (see the audit log).
  const detail = await serverApiFetchOrNotFound<InteractionDetail>(`/api/v1/admin/ai-quality/interactions/${encodeURIComponent(questionId)}`);
  const hasText = detail.question !== null && detail.answer !== null;
  const day = detail.createdAt.slice(0, 10);
  const backHref = `/admin/ai-quality/interactions${qs({ from: day, to: day, chapterId: detail.chapterId })}`;

  return (
    <div className="space-y-6 sm:space-y-8">
      <div>
        <AdminBackLink href="/admin/ai-quality/interactions">← Inspector</AdminBackLink>
      </div>
      <AdminPageHeader
        eyebrow="AI learning experience"
        title="Question and answer"
        description={
          <>
            Asked by learner <span className="font-mono">{detail.learner}</span> on{" "}
            <time dateTime={detail.createdAt}>{new Date(detail.createdAt).toLocaleString()}</time>. Your view of this text has been recorded in the audit log.
          </>
        }
      />

      {!hasText ? (
        <p role="note" className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm leading-6 text-muted-foreground">
          {detail.contentPurgedAt
            ? `The question and answer text was removed on ${new Date(detail.contentPurgedAt).toLocaleDateString()}, after the ${detail.retentionDays}-day retention period. The learner's rating and the scores are kept.`
            : detail.question === null && detail.answer === null
              ? "This question was asked before answer tracking began, so its text was never stored."
              : "The assistant billed this call but returned no usable answer, so only the question was stored."}
        </p>
      ) : null}

      <AdminPanel>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Course">{detail.courseTitle ?? "Unknown course"}</Fact>
          <Fact label="Chapter">
            <Link href={backHref} className="underline-offset-4 hover:underline">
              {detail.chapterTitle ?? "Removed chapter"}
            </Link>
          </Fact>
          <Fact label="Category">{detail.category ? (QUESTION_CATEGORY_LABELS[detail.category as QuestionCategory] ?? detail.category) : "Not categorized"}</Fact>
          <Fact label="Response time">{fmtMs(detail.latencyMs)}</Fact>
          <Fact label="Model">{detail.model ?? "Not recorded"}</Fact>
          <Fact label="Tokens (in / out)">
            {fmtNum(detail.inputTokens)} / {fmtNum(detail.outputTokens)}
          </Fact>
          <Fact label="Asked this question">{detail.learnerRepeats == null ? "Not available" : detail.learnerRepeats > 1 ? `${detail.learnerRepeats} times by this learner` : "Once"}</Fact>
          <Fact label="Follow-up">
            {detail.followUpOf ? (
              <Link href={`/admin/ai-quality/interactions/${detail.followUpOf.id}`} className="underline-offset-4 hover:underline">
                {detail.followUpOf.questionExcerpt ?? "Earlier question (text removed)"}
              </Link>
            ) : detail.isFollowUp ? (
              "Yes (earlier question not linked)"
            ) : (
              "No"
            )}
          </Fact>
        </dl>
        {detail.signals.length > 0 || detail.declined ? (
          <p className="mt-4 text-xs text-muted-foreground">
            {[detail.declined ? "The assistant declined this question." : null, ...detail.signals.map((signal) => `${QUESTION_SIGNAL_LABELS[signal as QuestionSignal] ?? signal}.`)].filter(Boolean).join(" ")}
          </p>
        ) : null}
      </AdminPanel>

      {hasText ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <AdminSection title="Learner's question" className="mt-0">
            <AdminPanel>
              <p className="whitespace-pre-wrap break-words text-sm leading-6">{detail.question}</p>
            </AdminPanel>
          </AdminSection>
          <AdminSection title="AI answer" description={detail.answerChars ? `${fmtNum(detail.answerChars)} characters, shown as plain text.` : undefined} className="mt-0">
            <AdminPanel>
              <p className="whitespace-pre-wrap break-words text-sm leading-6">{detail.answer}</p>
            </AdminPanel>
          </AdminSection>
        </div>
      ) : null}

      <AdminSection title="Learner feedback" description="What the learner chose to tell us. No feedback means the learner gave none, not that the answer was good." className="mt-0">
        <AdminPanel>
          {detail.rating ? (
            <div className="space-y-2 text-sm">
              <p>
                <span className={detail.rating === "HELPFUL" ? "font-medium text-emerald-600 dark:text-emerald-400" : "font-medium text-destructive"}>
                  {detail.rating === "HELPFUL" ? "Helpful" : "Not helpful"}
                </span>
                {detail.feedbackAt ? (
                  <span className="text-muted-foreground">
                    {" "}
                    · <time dateTime={detail.feedbackAt}>{new Date(detail.feedbackAt).toLocaleString()}</time>
                  </span>
                ) : null}
              </p>
              {detail.reasons.length > 0 ? <p className="text-muted-foreground">Reported: {detail.reasons.map((reason) => FEEDBACK_REASON_LABELS[reason as FeedbackReason] ?? reason).join(", ")}</p> : null}
              {detail.feedbackComment ? <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/50 px-3 py-2">{detail.feedbackComment}</p> : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">The learner did not rate this answer.</p>
          )}
        </AdminPanel>
      </AdminSection>

      <AdminSection title="Evaluation" description="Heuristic checks, an AI evaluator and human review are kept separate. Accuracy comes only from a human review." className="mt-0">
        <InteractionReview questionId={detail.id} initial={detail.evaluations} canEvaluate={hasText} />
      </AdminSection>
    </div>
  );
}
