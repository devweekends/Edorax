import Link from "next/link";
import type { ReactNode } from "react";
import { serverApiFetch } from "@/lib/api-server";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import {
  AdminEmptyState,
  AdminPageHeader,
  AdminPanel,
  AdminSection,
  AdminTable,
  AdminTableBody,
  AdminTableCell,
  AdminTableHead,
  AdminTableHeaderCell,
  AdminTableRow,
} from "@/components/admin/admin-ui";
import { AdminQueryForm } from "@/components/admin/admin-query-form";
import { BarList, ClockBars, QuestionsTrendChart, SatisfactionTrendChart } from "@/components/admin/ai-quality/charts";
import { NO_DATA, fmtMs, fmtNum, fmtPct, fmtScore, qs } from "@/components/admin/ai-quality/format";
import {
  EVALUATION_FLAG_LABELS,
  EVALUATOR_KINDS,
  EVALUATOR_LABELS,
  FEEDBACK_REASON_LABELS,
  QUESTION_CATEGORY_LABELS,
  type AiQualityOverview,
  type EvaluatorKind,
  type FeedbackReason,
  type FrequentQuestionsView,
  type LearningIssuesView,
} from "@/shared/api/ai-quality";

const inputClass =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function StatCard({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-[0_1px_2px_rgb(10_15_44/4%)]">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1.5 text-2xl font-semibold tabular-nums tracking-tight", tone === "good" && "text-emerald-600 dark:text-emerald-400", tone === "bad" && "text-destructive")}>
        {value}
      </p>
      {note ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{note}</p> : null}
    </div>
  );
}

const categoryLabel = (key: string) => QUESTION_CATEGORY_LABELS[key as keyof typeof QUESTION_CATEGORY_LABELS] ?? key;
const reasonLabel = (key: string) => FEEDBACK_REASON_LABELS[key as FeedbackReason] ?? key;
const flagLabel = (key: string) => EVALUATION_FLAG_LABELS[key] ?? key;

const EVALUATION_BLURBS: Record<EvaluatorKind, string> = {
  RULE: "Automatic structural checks on every stored answer. They can find problems such as a cut-off or off-topic answer. They cannot confirm that an answer is good.",
  AI: "An independent model scores answers an administrator selects, against the chapter text. It reports how well an answer agrees with the chapter, not whether it is factually correct.",
  HUMAN: "A person's review. This is the only source of accuracy scores, so accuracy is blank until someone has reviewed answers.",
};

export default async function AdminAiQualityPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; courseId?: string }>;
}) {
  const sp = await searchParams;
  const from = sp.from && DATE.test(sp.from) ? sp.from : undefined;
  const to = sp.to && DATE.test(sp.to) ? sp.to : undefined;
  const courseId = sp.courseId?.trim().slice(0, 100) || undefined;
  const query = qs({ from, to, courseId });

  const [overview, frequent, negative, issues] = await Promise.all([
    serverApiFetch<AiQualityOverview>(`/api/v1/admin/ai-quality/overview${query}`),
    serverApiFetch<FrequentQuestionsView>(`/api/v1/admin/ai-quality/frequent-questions${qs({ from, to, courseId, sort: "count", limit: 10 })}`),
    serverApiFetch<FrequentQuestionsView>(`/api/v1/admin/ai-quality/frequent-questions${qs({ from, to, courseId, sort: "negative", limit: 10 })}`),
    serverApiFetch<LearningIssuesView>(`/api/v1/admin/ai-quality/learning-issues${query}`),
  ]);

  const { totals, feedback, latency, coverage } = overview;
  const range = overview.range;
  const inspectHref = (extra: Record<string, string | undefined> = {}) =>
    `/admin/ai-quality/interactions${qs({ from: range.from, to: range.to, courseId, ...extra })}`;
  const hasData = totals.questions > 0;

  return (
    <div className="space-y-6 sm:space-y-8">
      <AdminPageHeader
        eyebrow="AI learning experience"
        title="AI answer quality"
        description="How learners use the chapter assistant, what they ask, and what they say about the answers. Learner feedback, automatic checks and human review are shown separately, and none of them is a verified accuracy score on its own."
        actions={
          <>
            <Link href={inspectHref({ flag: "NEEDS_REVIEW" })} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              Review queue
            </Link>
            <Link href={inspectHref()} className={cn(buttonVariants({ size: "sm" }))}>
              Inspect questions
            </Link>
          </>
        }
      />

      <AdminQueryForm basePath="/admin/ai-quality" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="flex w-full flex-col gap-1 text-xs font-medium text-muted-foreground sm:w-44">
          From (UTC)
          <input type="date" name="from" defaultValue={range.from} className={inputClass} />
        </label>
        <label className="flex w-full flex-col gap-1 text-xs font-medium text-muted-foreground sm:w-44">
          To (UTC)
          <input type="date" name="to" defaultValue={range.to} className={inputClass} />
        </label>
        {courseId ? <input type="hidden" name="courseId" value={courseId} /> : null}
        <div className="flex items-center gap-3">
          <button type="submit" className={cn(buttonVariants({ variant: "outline" }))}>
            Apply
          </button>
          {from || to || courseId ? (
            <Link href="/admin/ai-quality" className="text-xs font-medium text-muted-foreground underline-offset-4 hover:underline">
              Reset
            </Link>
          ) : null}
        </div>
        {courseId ? (
          <p className="text-xs text-muted-foreground sm:ml-auto">
            Showing one course only.{" "}
            <Link href={`/admin/ai-quality${qs({ from, to })}`} className="underline-offset-4 hover:underline">
              Show all courses
            </Link>
          </p>
        ) : null}
      </AdminQueryForm>

      {coverage.beforeTracking > 0 || coverage.textRemoved > 0 ? (
        <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm leading-6 text-muted-foreground" role="note">
          <span className="font-medium text-foreground">Data coverage.</span> Of {fmtNum(totals.questions)} questions in this range, {fmtNum(coverage.withText)} still have their text stored.
          {coverage.beforeTracking > 0 ? ` ${fmtNum(coverage.beforeTracking)} were asked before answer tracking began, so only their usage counts exist.` : ""}
          {coverage.textRemoved > 0 ? ` ${fmtNum(coverage.textRemoved)} had their text removed after ${overview.retentionDays} days; their counts, ratings and scores are kept.` : ""}
        </p>
      ) : null}

      {!hasData ? (
        <AdminEmptyState
          title="No questions in this range"
          description="Nobody asked the chapter assistant a question between these dates. Try a wider range. Nothing is estimated or filled in."
          action={
            <Link href="/admin/ai-quality" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              Reset filters
            </Link>
          }
        />
      ) : (
        <>
          <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Questions asked" value={fmtNum(totals.questions)} note={`${fmtNum(totals.followUps)} were follow-ups`} />
            <StatCard
              label="Answers recorded"
              value={fmtNum(totals.responses)}
              note={totals.responses < totals.questions ? `${fmtNum(totals.questions - totals.responses)} questions have no recorded answer (older rows or no usable answer).` : "Every question has a recorded answer."}
            />
            <StatCard label="Active learners" value={fmtNum(totals.activeUsers)} note={`${fmtNum(totals.avgQuestionsPerUser, 1)} questions per learner on average`} />
            <StatCard
              label="Median response time"
              value={fmtMs(latency.p50Ms)}
              note={latency.measured > 0 ? `Average ${fmtMs(latency.avgMs)}, slowest 5% over ${fmtMs(latency.p95Ms)}. Measured on ${fmtNum(latency.measured)} answers.` : "Not recorded for these questions."}
            />
            <StatCard
              label="Rated helpful"
              value={fmtPct(feedback.helpfulPct)}
              tone={feedback.helpfulPct != null && feedback.helpfulPct >= 70 ? "good" : undefined}
              note={feedback.total > 0 ? `Of ${fmtNum(feedback.total)} rated answers. Learners who did not rate are not counted.` : "No answers have been rated yet."}
            />
            <StatCard
              label="Rated not helpful"
              value={fmtPct(feedback.notHelpfulPct)}
              tone={feedback.notHelpfulPct != null && feedback.notHelpfulPct >= 30 ? "bad" : undefined}
              note={feedback.total > 0 ? `${fmtNum(feedback.notHelpful)} of ${fmtNum(feedback.total)} rated answers.` : "No answers have been rated yet."}
            />
            <StatCard
              label="Feedback rate"
              value={fmtPct(feedback.responseRatePct)}
              note="Share of recorded answers a learner rated. A low rate means ratings may not represent everyone."
            />
            <StatCard label="Declined as off-topic" value={fmtNum(totals.declined)} note="The assistant refused. Not counted as a poor answer." />
          </section>

          <AdminSection title="Usage over time" description="Questions per day, coloured by how learners rated the answer.">
            <AdminPanel>
              <QuestionsTrendChart days={overview.daily} />
            </AdminPanel>
          </AdminSection>

          <div className="grid gap-6 lg:grid-cols-2">
            <AdminSection title="Satisfaction trend" description="Helpful share of rated answers, per day." className="mt-4">
              <AdminPanel>
                <SatisfactionTrendChart days={overview.daily} />
              </AdminPanel>
            </AdminSection>
            <AdminSection title="What learners report" description="Reasons given with a not helpful rating." className="mt-4">
              <AdminPanel>
                <BarList
                  tone="bg-destructive"
                  items={overview.reasons.map((item) => ({ key: item.key, label: reasonLabel(item.key), count: item.count }))}
                  empty="No reasons reported in this range."
                />
              </AdminPanel>
            </AdminSection>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <AdminSection title="Question categories" description="Assigned by keyword rules when the question was asked. A grouping aid, not a perfect classification." className="mt-4">
              <AdminPanel>
                <BarList items={overview.categories.map((item) => ({ key: item.key, label: categoryLabel(item.key), count: item.count }))} />
              </AdminPanel>
            </AdminSection>
            <AdminSection title="Most active learning periods" description="Questions by time of day and weekday, in UTC." className="mt-4">
              <AdminPanel className="space-y-6">
                <ClockBars values={overview.byHour} kind="hour" />
                <ClockBars values={overview.byWeekday} kind="weekday" />
              </AdminPanel>
            </AdminSection>
          </div>

          <AdminSection
            title="Frequently asked questions"
            description="Questions asked at least twice with the same wording (ignoring case and punctuation). Differently worded versions of one question are counted separately."
          >
            <QuestionTable view={frequent} empty="No question was asked more than once in this range." />
          </AdminSection>

          <AdminSection title="Questions with the most negative feedback" description="Grouped by wording, worst first. Opening a question from the inspector is recorded in the audit log.">
            <QuestionTable view={negative} empty="No answers were rated not helpful in this range." negative />
          </AdminSection>

          <AdminSection title="Learning experience signals" description="Patterns that point to gaps in the course content or in the assistant's answers. These come from learners' wording and ratings, so treat them as leads to check.">
            <section aria-label="Learning signals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Follow-up rate" value={fmtPct(issues.totals.followUpRatePct)} note={`${fmtNum(issues.totals.followUps)} of ${fmtNum(issues.totals.questions)} questions`} />
              <StatCard label="Asked for a simpler explanation" value={fmtNum(issues.totals.simplifyRequests)} />
              <StatCard label="Said the answer was wrong" value={fmtNum(issues.totals.corrections)} note={`${fmtNum(issues.totals.reportedIncorrect)} also rated an answer incorrect`} />
              <StatCard label="Asked for clarification" value={fmtNum(issues.totals.clarifications)} />
              <StatCard
                label="Repeated questions"
                value={fmtNum(issues.totals.repeatedQuestionGroups)}
                note={`${fmtNum(issues.totals.learnersRepeating)} learners asked the same question again in a chapter. Needs stored text, so older questions are not counted.`}
              />
              <StatCard label="Rated incomplete" value={fmtNum(issues.totals.reportedIncomplete)} />
              <StatCard label="Rated irrelevant" value={fmtNum(issues.totals.reportedIrrelevant)} />
            </section>

            <h3 className="mt-6 text-sm font-semibold">Chapters generating the most questions</h3>
            <p className="mt-1 text-xs text-muted-foreground">Only chapters with at least {issues.minChapterSample} questions are listed, so a single question cannot make a problem chapter.</p>
            <div className="mt-3">
              {issues.chapters.length === 0 ? (
                <AdminEmptyState title="No chapter has enough questions yet" description={`A chapter needs at least ${issues.minChapterSample} questions in this range to be listed.`} />
              ) : (
                <AdminTable minWidth="820px">
                  <AdminTableHead>
                    <tr>
                      <AdminTableHeaderCell>Chapter</AdminTableHeaderCell>
                      <AdminTableHeaderCell align="right">Questions</AdminTableHeaderCell>
                      <AdminTableHeaderCell align="right">Learners</AdminTableHeaderCell>
                      <AdminTableHeaderCell align="right">Follow-up rate</AdminTableHeaderCell>
                      <AdminTableHeaderCell align="right">Simpler requests</AdminTableHeaderCell>
                      <AdminTableHeaderCell align="right">Repeats</AdminTableHeaderCell>
                      <AdminTableHeaderCell align="right">Not helpful</AdminTableHeaderCell>
                    </tr>
                  </AdminTableHead>
                  <AdminTableBody>
                    {issues.chapters.map((chapter) => (
                      <AdminTableRow key={chapter.chapterId}>
                        <AdminTableCell className="max-w-xs">
                          <Link href={inspectHref({ courseId: chapter.courseId, chapterId: chapter.chapterId })} className="font-medium underline-offset-4 hover:underline">
                            {chapter.chapterTitle ?? "Removed chapter"}
                          </Link>
                          <p className="truncate text-xs text-muted-foreground">{chapter.courseTitle ?? "Unknown course"}</p>
                        </AdminTableCell>
                        <AdminTableCell align="right" className="tabular-nums">{fmtNum(chapter.questions)}</AdminTableCell>
                        <AdminTableCell align="right" className="tabular-nums">{fmtNum(chapter.learners)}</AdminTableCell>
                        <AdminTableCell align="right" className="tabular-nums">{fmtPct(chapter.followUpRatePct)}</AdminTableCell>
                        <AdminTableCell align="right" className="tabular-nums">{fmtNum(chapter.simplifyRequests)}</AdminTableCell>
                        <AdminTableCell align="right" className="tabular-nums">{fmtNum(chapter.repeatedQuestionGroups)}</AdminTableCell>
                        <AdminTableCell align="right" className="tabular-nums">
                          {chapter.feedback > 0 ? `${fmtPct(chapter.notHelpfulPct)} of ${chapter.feedback}` : NO_DATA}
                        </AdminTableCell>
                      </AdminTableRow>
                    ))}
                  </AdminTableBody>
                </AdminTable>
              )}
            </div>
          </AdminSection>

          <AdminSection
            title="How answers are evaluated"
            description="Three kinds of evaluation are kept apart on purpose. An automatic score is never a verified accuracy score."
          >
            <div className="grid gap-4 lg:grid-cols-3">
              {EVALUATOR_KINDS.map((kind) => {
                const summary = overview.evaluation[kind];
                return (
                  <AdminPanel key={kind} className="flex flex-col gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">{EVALUATOR_LABELS[kind]}</h3>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{EVALUATION_BLURBS[kind]}</p>
                    </div>
                    <p className="text-sm tabular-nums">
                      <span className="text-lg font-semibold">{fmtNum(summary.evaluated)}</span> answers evaluated
                    </p>
                    {summary.evaluated > 0 ? (
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                        <dt className="text-muted-foreground">Relevance</dt>
                        <dd className="text-right tabular-nums">{fmtScore(summary.avgRelevance)}</dd>
                        <dt className="text-muted-foreground">Completeness</dt>
                        <dd className="text-right tabular-nums">{fmtScore(summary.avgCompleteness)}</dd>
                        <dt className="text-muted-foreground">Clarity</dt>
                        <dd className="text-right tabular-nums">{fmtScore(summary.avgClarity)}</dd>
                        <dt className="text-muted-foreground">Accuracy</dt>
                        <dd className="text-right tabular-nums">{kind === "HUMAN" ? fmtScore(summary.avgAccuracy) : "not assessed"}</dd>
                      </dl>
                    ) : (
                      <p className="text-sm text-muted-foreground">{kind === "AI" ? "None yet. Run one from an answer in the inspector." : kind === "HUMAN" ? "No answer has been reviewed yet." : "No stored answers have been checked in this range."}</p>
                    )}
                    {summary.flags.length > 0 ? (
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">Most common flags</p>
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {summary.flags.slice(0, 5).map((flag) => (
                            <li key={flag.key} className="flex justify-between gap-3">
                              <span>{flagLabel(flag.key)}</span>
                              <span className="tabular-nums text-muted-foreground">{flag.count}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </AdminPanel>
                );
              })}
            </div>
          </AdminSection>

          <AdminSection title="Busiest chapters" description="Select a chapter to inspect its questions.">
            <AdminTable minWidth="640px">
              <AdminTableHead>
                <tr>
                  <AdminTableHeaderCell>Chapter</AdminTableHeaderCell>
                  <AdminTableHeaderCell align="right">Questions</AdminTableHeaderCell>
                  <AdminTableHeaderCell align="right">Follow-ups</AdminTableHeaderCell>
                  <AdminTableHeaderCell align="right">Not helpful</AdminTableHeaderCell>
                </tr>
              </AdminTableHead>
              <AdminTableBody>
                {overview.topChapters.map((chapter) => (
                  <AdminTableRow key={chapter.chapterId}>
                    <AdminTableCell className="max-w-xs">
                      <Link href={inspectHref({ courseId: chapter.courseId, chapterId: chapter.chapterId })} className="font-medium underline-offset-4 hover:underline">
                        {chapter.chapterTitle ?? "Removed chapter"}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">{chapter.courseTitle ?? "Unknown course"}</p>
                    </AdminTableCell>
                    <AdminTableCell align="right" className="tabular-nums">{fmtNum(chapter.questions)}</AdminTableCell>
                    <AdminTableCell align="right" className="tabular-nums">{fmtNum(chapter.followUps)}</AdminTableCell>
                    <AdminTableCell align="right" className="tabular-nums">{fmtNum(chapter.notHelpful)}</AdminTableCell>
                  </AdminTableRow>
                ))}
              </AdminTableBody>
            </AdminTable>
          </AdminSection>
        </>
      )}
    </div>
  );
}

function QuestionTable({ view, empty, negative = false }: { view: FrequentQuestionsView; empty: string; negative?: boolean }) {
  if (view.items.length === 0) return <AdminEmptyState title={empty} />;
  return (
    <AdminTable minWidth="720px">
      <AdminTableHead>
        <tr>
          <AdminTableHeaderCell>Question</AdminTableHeaderCell>
          <AdminTableHeaderCell>Category</AdminTableHeaderCell>
          <AdminTableHeaderCell align="right">Asked</AdminTableHeaderCell>
          <AdminTableHeaderCell align="right">Learners</AdminTableHeaderCell>
          <AdminTableHeaderCell align="right">{negative ? "Not helpful" : "Helpful / not"}</AdminTableHeaderCell>
        </tr>
      </AdminTableHead>
      <AdminTableBody>
        {view.items.map((item) => (
          <AdminTableRow key={`${item.sample}-${item.count}`}>
            <AdminTableCell className="max-w-md break-words">{item.sample}</AdminTableCell>
            <AdminTableCell className="whitespace-nowrap text-muted-foreground">{item.category ? categoryLabel(item.category) : "Not categorized"}</AdminTableCell>
            <AdminTableCell align="right" className="tabular-nums">{fmtNum(item.count)}</AdminTableCell>
            <AdminTableCell align="right" className="tabular-nums">{fmtNum(item.learners)}</AdminTableCell>
            <AdminTableCell align="right" className="tabular-nums">
              {negative ? fmtNum(item.notHelpful) : `${fmtNum(item.helpful)} / ${fmtNum(item.notHelpful)}`}
            </AdminTableCell>
          </AdminTableRow>
        ))}
      </AdminTableBody>
    </AdminTable>
  );
}
