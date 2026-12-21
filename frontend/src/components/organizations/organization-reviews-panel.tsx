"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardCheck, Inbox, RefreshCw, Search } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { organizationErrorText } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import { Dot } from "@/components/brand/dot";
import { AcceptAllAiDraftsButton } from "@/components/teach/accept-all-ai-drafts-button";
import { formatUsd } from "@/components/teach/format-usd";
import { ReviewContextLinks } from "@/components/teach/review-context-links";
import { ReviewQueueCard } from "@/components/teach/review-queue-card";
import { LocalDate } from "@/components/classes/local-date";
import { Button } from "@/components/ui/button";
import type { OrganizationDetail } from "@/shared/api/organizations";
import type { ReviewQueueView, ReviewedAnswersView } from "@/shared/api/teach";

type ReviewTab = "waiting" | "reviewed";

function ageBadge(submittedIso: string): string | null {
  const hours = Math.floor((Date.now() - new Date(submittedIso).getTime()) / (1000 * 60 * 60));
  if (!Number.isFinite(hours) || hours < 48) return null;
  const days = Math.floor(hours / 24);
  return `Waiting ${days}d`;
}

export function OrganizationReviewsPanel({
  detail,
  initialLearnerId,
}: {
  detail: OrganizationDetail;
  initialLearnerId?: string;
}) {
  const [tab, setTab] = useState<ReviewTab>("waiting");
  const [courseFilter, setCourseFilter] = useState<string>("");
  const [learnerFilter, setLearnerFilter] = useState<string>(initialLearnerId ?? "");
  const [search, setSearch] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  const requestKey = `${tab}:${detail.id}:${courseFilter}:${learnerFilter}:${reloadTick}`;

  const [waitingState, setWaitingState] = useState<{
    key: string | null;
    data: ReviewQueueView | null;
    error: string | null;
  }>({ key: null, data: null, error: null });

  const [reviewedState, setReviewedState] = useState<{
    key: string | null;
    data: ReviewedAnswersView | null;
    error: string | null;
  }>({ key: null, data: null, error: null });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ organizationId: detail.id });
    if (courseFilter) params.set("courseId", courseFilter);
    if (learnerFilter) params.set("learnerId", learnerFilter);

    if (tab === "waiting") {
      apiFetch<ReviewQueueView>(`/api/v1/teach/review?${params}`, { signal: controller.signal })
        .then((data) => {
          if (active) setWaitingState({ key: requestKey, data, error: null });
        })
        .catch((err) => {
          if (!active || (err instanceof Error && err.name === "AbortError")) return;
          setWaitingState((prev) => ({ ...prev, key: requestKey, error: organizationErrorText(err) }));
        });
    } else {
      apiFetch<ReviewedAnswersView>(`/api/v1/teach/review/reviewed?${params}`, { signal: controller.signal })
        .then((data) => {
          if (active) setReviewedState({ key: requestKey, data, error: null });
        })
        .catch((err) => {
          if (!active || (err instanceof Error && err.name === "AbortError")) return;
          setReviewedState((prev) => ({ ...prev, key: requestKey, error: organizationErrorText(err) }));
        });
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [tab, detail.id, courseFilter, learnerFilter, requestKey]);

  const waitingData = waitingState.data;
  const reviewedData = reviewedState.data;
  const loading = tab === "waiting" ? waitingState.key !== requestKey : reviewedState.key !== requestKey;
  const error = tab === "waiting" ? waitingState.error : reviewedState.error;
  const activeCourses = (tab === "waiting" ? waitingData?.courses : reviewedData?.courses) ?? [];
  const activeLearner = tab === "waiting" ? waitingData?.learner : reviewedData?.learner;

  const filteredWaiting = useMemo(() => {
    const items = waitingData?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.learnerLabel.toLowerCase().includes(q) ||
        item.courseTitle.toLowerCase().includes(q) ||
        item.chapterTitle.toLowerCase().includes(q),
    );
  }, [waitingData, search]);

  const filteredReviewed = useMemo(() => {
    const items = reviewedData?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.learnerLabel.toLowerCase().includes(q) ||
        item.courseTitle.toLowerCase().includes(q) ||
        item.chapterTitle.toLowerCase().includes(q),
    );
  }, [reviewedData, search]);

  const draftedItems = filteredWaiting.filter((item) => item.aiDraft);
  const sendable = draftedItems.filter((item) => item.aiDraft?.confidence !== "LOW");
  const unsure = draftedItems.length - sendable.length;

  return (
    <section aria-label="Student reviews" className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Reviews</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Grade open-ended answers and capstone submissions from students in {detail.name}.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => setReloadTick((tick) => tick + 1)}
          className="h-9 shrink-0"
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} aria-hidden />
          <span>Refresh</span>
        </Button>
      </header>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Review queue tabs"
            className="inline-flex overflow-hidden rounded-lg border border-border bg-background"
          >
            {(
              [
                { key: "waiting", label: "Pending", count: waitingData?.items.length },
                { key: "reviewed", label: "Reviewed", count: reviewedData?.items.length },
              ] as const
            ).map((item, idx) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.key)}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 px-3.5 text-sm font-medium transition-colors",
                    idx > 0 && "border-l border-border",
                    active
                      ? "bg-[#2434E0] text-white"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>{item.label}</span>
                  {typeof item.count === "number" ? (
                    <span className={cn("tabular-nums", active ? "text-white/80" : "text-muted-foreground")}>
                      ({item.count})
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search student, course, chapter..."
                aria-label="Search reviews"
                className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-9 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-[#2434E0] focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {activeCourses.length > 1 ? (
              <select
                aria-label="Filter by course"
                value={courseFilter}
                onChange={(event) => setCourseFilter(event.target.value)}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-[#2434E0] focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All courses</option>
                {activeCourses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </div>

        {activeLearner ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs">
            <span className="text-muted-foreground">
              Showing submissions from <span className="font-medium text-foreground">{activeLearner.label}</span>.
            </span>
            <button
              type="button"
              onClick={() => setLearnerFilter("")}
              className="font-medium text-[#2434E0] hover:underline"
            >
              Show all students
            </button>
          </div>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-card p-4 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {loading && !(tab === "waiting" ? waitingData : reviewedData) ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-44 rounded-xl border border-border bg-card" />
          <div className="h-44 rounded-xl border border-border bg-card" />
        </div>
      ) : tab === "waiting" ? (
        <>
          {sendable.length > 0 && waitingData ? (
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                {sendable.length} drafted {sendable.length === 1 ? "review is" : "reviews are"} ready to send.
                {unsure > 0 ? ` ${unsure} low-confidence draft stays for manual review.` : ""}
                {waitingData.draftCostUsd > 0 ? ` Total draft cost: ${formatUsd(waitingData.draftCostUsd)}.` : ""}
              </p>
              <AcceptAllAiDraftsButton
                responseIds={sendable.map((item) => item.id)}
                approveCount={sendable.filter((item) => item.aiDraft?.suggestedVerdict === "APPROVED").length}
                reviseCount={sendable.filter((item) => item.aiDraft?.suggestedVerdict !== "APPROVED").length}
                onChanged={() => setReloadTick((tick) => tick + 1)}
              />
            </div>
          ) : null}

          {filteredWaiting.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl border border-border bg-card px-6 py-12 text-center">
              <Dot mood="cheer" size={64} />
              <h3 className="mt-4 text-base font-semibold text-foreground">All caught up</h3>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                {search || courseFilter || learnerFilter
                  ? "No pending submissions match your current filters."
                  : "When students in your organization submit open-ended answers or capstones, they appear here for grading."}
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {filteredWaiting.map((item) => (
                <ReviewQueueCard
                  key={item.id}
                  item={item}
                  ageLabel={ageBadge(item.submittedAt)}
                  autoDraft={waitingData?.autoDraft ?? false}
                  onChanged={() => setReloadTick((tick) => tick + 1)}
                />
              ))}
            </ul>
          )}
        </>
      ) : filteredReviewed.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-border bg-card px-6 py-12 text-center">
          <Inbox className="size-8 text-muted-foreground" aria-hidden />
          <h3 className="mt-3 text-base font-semibold text-foreground">No reviewed answers yet</h3>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Submissions you approve or send back for revision appear here as a history log.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {filteredReviewed.map((item) => (
            <li key={item.id} className="rounded-xl border border-border bg-card p-4 text-card-foreground">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    <Link href={item.learnerHref} className="hover:text-[#2434E0] hover:underline">
                      {item.learnerLabel}
                    </Link>
                    <span className="font-normal text-muted-foreground"> · attempt {item.attempt}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {item.courseTitle}
                    {item.moduleTitle ? ` › ${item.moduleTitle}` : ""} › {item.chapterTitle}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                  <span
                    className={cn(
                      "rounded-md px-2.5 py-0.5",
                      item.verdict === "APPROVED"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "bg-amber-500/15 text-amber-800 dark:text-amber-200",
                    )}
                  >
                    {item.verdict === "APPROVED" ? "Approved" : "Sent back"}
                    {item.score !== null ? ` · ${item.score}/${item.maxScore}` : ""}
                  </span>
                  {item.superseded ? (
                    <span className="rounded-md bg-muted px-2 py-0.5 text-muted-foreground">Newer attempt sent</span>
                  ) : null}
                </div>
              </div>

              <p className="mt-2 text-xs text-muted-foreground">
                Submitted <LocalDate iso={item.submittedAt} withTime /> · reviewed{" "}
                <LocalDate iso={item.reviewedAt} withTime />
                {item.reviewerName ? ` by ${item.reviewerName}` : ""}
              </p>

              <ReviewContextLinks item={item} className="mt-2" />

              {item.feedback ? (
                <div className="mt-3 rounded-lg border border-border bg-muted/30 p-3 text-sm text-foreground">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Feedback</p>
                  <p className="mt-1 whitespace-pre-wrap">{item.feedback}</p>
                </div>
              ) : null}

              <div className="mt-3 flex justify-end">
                <Link
                  href={`/review/${item.id}`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2434E0] hover:underline"
                >
                  <ClipboardCheck className="size-3.5" aria-hidden />
                  <span>Open full review</span>
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
