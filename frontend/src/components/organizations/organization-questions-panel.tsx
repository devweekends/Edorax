"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { organizationErrorText } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import { Dot } from "@/components/brand/dot";
import { HelpInboxList } from "@/components/teach/help-inbox-list";
import { Button } from "@/components/ui/button";
import type { OrganizationDetail } from "@/shared/api/organizations";
import type { MentorHelpInboxView } from "@/shared/api/teach";

type StatusFilter = "open" | "resolved" | "all";
type KindFilter = "all" | "questions" | "reports" | "messages";

export function OrganizationQuestionsPanel({
  detail,
  initialLearnerId,
}: {
  detail: OrganizationDetail;
  initialLearnerId?: string;
}) {
  const [status, setStatus] = useState<StatusFilter>("open");
  const [kind, setKind] = useState<KindFilter>("all");
  const [courseFilter, setCourseFilter] = useState<string>("");
  const [learnerFilter, setLearnerFilter] = useState<string>(initialLearnerId ?? "");
  const [reloadTick, setReloadTick] = useState(0);

  const requestKey = `${detail.id}:${status}:${kind}:${courseFilter}:${learnerFilter}:${reloadTick}`;
  const [state, setState] = useState<{
    key: string | null;
    data: MentorHelpInboxView | null;
    error: string | null;
  }>({ key: null, data: null, error: null });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ organizationId: detail.id, status, kind });
    if (courseFilter) params.set("courseId", courseFilter);
    if (learnerFilter) params.set("learnerId", learnerFilter);

    apiFetch<MentorHelpInboxView>(`/api/v1/teach/help/threads?${params}`, { signal: controller.signal })
      .then((data) => {
        if (active) setState({ key: requestKey, data, error: null });
      })
      .catch((err) => {
        if (!active || (err instanceof Error && err.name === "AbortError")) return;
        setState((prev) => ({ ...prev, key: requestKey, error: organizationErrorText(err) }));
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [detail.id, status, kind, courseFilter, learnerFilter, requestKey]);

  const { data, error } = state;
  const loading = state.key !== requestKey;
  const threads = data?.threads ?? [];
  const openThreads = threads.filter((t) => t.status === "OPEN").length;
  const needsReply = data?.needsReplyCount ?? 0;

  return (
    <section aria-label="Student questions" className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Student questions</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Reply to lesson questions, review reported issues, and resolve conversations inside {detail.name}.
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
            aria-label="Question status"
            className="inline-flex overflow-hidden rounded-lg border border-border bg-background"
          >
            {(
              [
                { key: "open", label: data ? `Open (${data.openCount})` : "Open" },
                { key: "resolved", label: "Resolved" },
                { key: "all", label: "All" },
              ] as const
            ).map((item, idx) => {
              const active = status === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatus(item.key)}
                  className={cn(
                    "h-9 px-3.5 text-sm font-medium transition-colors",
                    idx > 0 && "border-l border-border",
                    active
                      ? "bg-[#2434E0] text-white"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by type"
              value={kind}
              onChange={(event) => setKind(event.target.value as KindFilter)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-[#2434E0] focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">All types</option>
              <option value="questions">Questions</option>
              <option value="reports">Lesson reports</option>
              <option value="messages">Direct messages</option>
            </select>

            {data && data.courses.length > 1 ? (
              <select
                aria-label="Filter by course"
                value={courseFilter}
                onChange={(event) => setCourseFilter(event.target.value)}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-[#2434E0] focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All courses</option>
                {data.courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </div>

        {status !== "resolved" && threads.length > 0 ? (
          <p className="border-t border-border/60 pt-2.5 text-xs text-muted-foreground">
            {needsReply > 0
              ? `${needsReply} ${needsReply === 1 ? "conversation needs" : "conversations need"} your reply (${Math.max(0, openThreads - needsReply)} waiting on student).`
              : `No replies waiting. ${openThreads} open ${openThreads === 1 ? "thread can" : "threads can"} be marked resolved when complete.`}
          </p>
        ) : null}

        {data?.learner ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs">
            <span className="text-muted-foreground">
              Showing threads from <span className="font-medium text-foreground">{data.learner.label}</span>.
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

      {loading && !data ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-56 rounded-xl border border-border bg-card" />
        </div>
      ) : threads.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-border bg-card px-6 py-12 text-center">
          <Dot mood="cheer" size={64} />
          <h3 className="mt-4 text-base font-semibold text-foreground">
            {status === "open" ? "No open student questions" : "No conversations found"}
          </h3>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            When students ask a question inside a chapter or report an issue, their thread appears here so you can reply directly.
          </p>
        </div>
      ) : (
        <HelpInboxList
          key={`${status}:${kind}:${courseFilter}:${threads.map((t) => t.id).join(",")}`}
          threads={threads}
          onChanged={() => setReloadTick((tick) => tick + 1)}
        />
      )}
    </section>
  );
}
