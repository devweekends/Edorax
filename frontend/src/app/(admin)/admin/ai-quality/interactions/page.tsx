import Link from "next/link";
import { serverApiFetch } from "@/lib/api-server";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import {
  AdminBackLink,
  AdminEmptyState,
  AdminPageHeader,
  AdminTable,
  AdminTableBody,
  AdminTableCell,
  AdminTableHead,
  AdminTableHeaderCell,
  AdminTableRow,
  adminSelectClassName,
} from "@/components/admin/admin-ui";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { AdminQueryForm } from "@/components/admin/admin-query-form";
import { qs } from "@/components/admin/ai-quality/format";
import {
  EVALUATION_FLAG_LABELS,
  FEEDBACK_REASON_LABELS,
  INTERACTION_FILTER_FLAGS,
  QUESTION_CATEGORIES,
  QUESTION_CATEGORY_LABELS,
  QUESTION_SIGNAL_LABELS,
  type FeedbackReason,
  type InteractionFilterFlag,
  type InteractionList,
  type QuestionCategory,
  type QuestionSignal,
} from "@/shared/api/ai-quality";

const inputClass =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const FLAG_LABELS: Record<InteractionFilterFlag, string> = {
  NEEDS_REVIEW: "Needs review",
  REPEATED: "Repeated by the same learner",
  FOLLOW_UP: "Follow-up questions",
  DECLINED: "Declined by the assistant",
  SIMPLIFY_REQUEST: "Asked for a simpler explanation",
  CORRECTION: "Said the answer was wrong",
};

type Params = {
  from?: string;
  to?: string;
  courseId?: string;
  chapterId?: string;
  category?: string;
  rating?: string;
  flag?: string;
  page?: string;
};

export default async function AdminAiInteractionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const filters = {
    from: sp.from && DATE.test(sp.from) ? sp.from : undefined,
    to: sp.to && DATE.test(sp.to) ? sp.to : undefined,
    courseId: sp.courseId?.trim().slice(0, 100) || undefined,
    chapterId: sp.chapterId?.trim().slice(0, 100) || undefined,
    category: (QUESTION_CATEGORIES as readonly string[]).includes(sp.category ?? "") ? sp.category : undefined,
    rating: ["HELPFUL", "NOT_HELPFUL", "NONE"].includes(sp.rating ?? "") ? sp.rating : undefined,
    flag: (INTERACTION_FILTER_FLAGS as readonly string[]).includes(sp.flag ?? "") ? sp.flag : undefined,
  };
  const page = Number(sp.page) || 1;

  const { items, page: pagination } = await serverApiFetch<InteractionList>(
    `/api/v1/admin/ai-quality/interactions${qs({ ...filters, page: page > 1 ? page : undefined })}`
  );

  const hrefFor = (next: number) => `/admin/ai-quality/interactions${qs({ ...filters, page: next > 1 ? next : undefined })}`;
  const filtered = Object.values(filters).some(Boolean);
  const backHref = `/admin/ai-quality${qs({ from: filters.from, to: filters.to, courseId: filters.courseId })}`;

  return (
    <div className="space-y-6 sm:space-y-8">
      <div>
        <AdminBackLink href={backHref}>← AI answer quality</AdminBackLink>
      </div>
      <AdminPageHeader
        eyebrow="AI learning experience"
        title="Question and answer inspector"
        description="Learners appear as a pseudonym, never by name or email. The list shows only the start of each question. Opening one shows the full question and answer and is recorded in the audit log."
      />

      <AdminQueryForm basePath="/admin/ai-quality/interactions" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          From (UTC)
          <input type="date" name="from" defaultValue={filters.from} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          To (UTC)
          <input type="date" name="to" defaultValue={filters.to} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Category
          <select name="category" defaultValue={filters.category ?? ""} className={adminSelectClassName}>
            <option value="">All categories</option>
            {QUESTION_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {QUESTION_CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Learner feedback
          <select name="rating" defaultValue={filters.rating ?? ""} className={adminSelectClassName}>
            <option value="">Any</option>
            <option value="NOT_HELPFUL">Not helpful</option>
            <option value="HELPFUL">Helpful</option>
            <option value="NONE">No feedback given</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Show
          <select name="flag" defaultValue={filters.flag ?? ""} className={adminSelectClassName}>
            <option value="">Everything</option>
            {INTERACTION_FILTER_FLAGS.map((flag) => (
              <option key={flag} value={flag}>
                {FLAG_LABELS[flag]}
              </option>
            ))}
          </select>
        </label>
        {filters.courseId ? <input type="hidden" name="courseId" value={filters.courseId} /> : null}
        {filters.chapterId ? <input type="hidden" name="chapterId" value={filters.chapterId} /> : null}
        <div className="flex items-center gap-3">
          <button type="submit" className={cn(buttonVariants({ variant: "outline" }))}>
            Apply
          </button>
          {filtered ? (
            <Link href="/admin/ai-quality/interactions" className="text-xs font-medium text-muted-foreground underline-offset-4 hover:underline">
              Clear
            </Link>
          ) : null}
        </div>
      </AdminQueryForm>

      {filters.chapterId ? <p className="text-xs text-muted-foreground">Showing one chapter only.</p> : null}
      <p className="text-xs tabular-nums text-muted-foreground">
        {pagination.total.toLocaleString()} {pagination.total === 1 ? "question" : "questions"}
        {filtered ? " match" : ""}
      </p>

      {items.length === 0 ? (
        <AdminEmptyState
          title={filtered ? "No questions match these filters" : "No questions in the last 30 days"}
          description={filtered ? "Try a wider date range or fewer filters." : "Choose a date range to look further back."}
        />
      ) : (
        <AdminTable minWidth="980px">
          <AdminTableHead>
            <tr>
              <AdminTableHeaderCell>When</AdminTableHeaderCell>
              <AdminTableHeaderCell>Learner</AdminTableHeaderCell>
              <AdminTableHeaderCell>Question</AdminTableHeaderCell>
              <AdminTableHeaderCell>Feedback</AdminTableHeaderCell>
              <AdminTableHeaderCell>Notes</AdminTableHeaderCell>
              <AdminTableHeaderCell>Evaluated</AdminTableHeaderCell>
            </tr>
          </AdminTableHead>
          <AdminTableBody>
            {items.map((item) => {
              const notes = [
                item.isFollowUp ? "Follow-up" : null,
                item.declined ? EVALUATION_FLAG_LABELS.DECLINED : null,
                ...item.signals.map((signal) => QUESTION_SIGNAL_LABELS[signal as QuestionSignal] ?? signal),
              ].filter(Boolean);
              return (
                <AdminTableRow key={item.id}>
                  <AdminTableCell className="whitespace-nowrap text-muted-foreground">
                    <time dateTime={item.createdAt} className="tabular-nums">
                      {new Date(item.createdAt).toLocaleString()}
                    </time>
                  </AdminTableCell>
                  <AdminTableCell className="font-mono text-xs">{item.learner}</AdminTableCell>
                  <AdminTableCell className="max-w-md">
                    <Link href={`/admin/ai-quality/interactions/${item.id}`} className="break-words font-medium underline-offset-4 hover:underline">
                      {item.questionExcerpt ?? "Text not stored (open for details)"}
                    </Link>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {item.chapterTitle ?? "Removed chapter"} · {item.courseTitle ?? "Unknown course"}
                      {item.category ? ` · ${QUESTION_CATEGORY_LABELS[item.category as QuestionCategory] ?? item.category}` : ""}
                    </p>
                  </AdminTableCell>
                  <AdminTableCell className="whitespace-nowrap">
                    {item.rating === "HELPFUL" ? (
                      <span className="text-emerald-600 dark:text-emerald-400">Helpful</span>
                    ) : item.rating === "NOT_HELPFUL" ? (
                      <span className="text-destructive">
                        Not helpful
                        {item.reasons.length ? <span className="block text-xs text-muted-foreground">{item.reasons.map((reason) => FEEDBACK_REASON_LABELS[reason as FeedbackReason] ?? reason).join(", ")}</span> : null}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">None given</span>
                    )}
                  </AdminTableCell>
                  <AdminTableCell className="max-w-48 text-xs text-muted-foreground">{notes.length ? notes.join(" · ") : "—"}</AdminTableCell>
                  <AdminTableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {[item.evaluated.RULE ? "Checks" : null, item.evaluated.AI ? "AI" : null, item.evaluated.HUMAN ? "Human" : null].filter(Boolean).join(" · ") || "Not yet"}
                  </AdminTableCell>
                </AdminTableRow>
              );
            })}
          </AdminTableBody>
        </AdminTable>
      )}

      <AdminPagination page={pagination} hrefFor={hrefFor} />
    </div>
  );
}
