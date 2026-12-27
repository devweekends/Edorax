import { AlertTriangle, Circle, CircleCheck, Clock, CirclePause, ShieldAlert, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type IssueKind = "at-risk" | "stuck" | "integrity" | "pending-review" | "not-started" | "completed";

const ISSUES: Record<IssueKind, { label: string; icon: LucideIcon; className: string }> = {
  "at-risk": { label: "At risk", icon: AlertTriangle, className: "bg-amber-500/10 text-amber-800 dark:text-amber-300" },
  stuck: { label: "Stuck", icon: CirclePause, className: "bg-orange-500/10 text-orange-800 dark:text-orange-300" },
  integrity: { label: "Integrity flag", icon: ShieldAlert, className: "bg-red-500/10 text-red-800 dark:text-red-300" },
  "pending-review": { label: "Pending review", icon: Clock, className: "bg-blue-500/10 text-blue-800 dark:text-blue-300" },
  "not-started": { label: "Not started", icon: Circle, className: "bg-muted text-muted-foreground" },
  completed: { label: "Completed", icon: CircleCheck, className: "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" },
};

/** One symbol set everywhere: icon + words, never colour alone. */
export function IssueSymbol({ kind, label }: { kind: IssueKind; label?: string }) {
  const issue = ISSUES[kind];
  const Icon = issue.icon;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", issue.className)}>
      <Icon className="size-3.5" aria-hidden /> {label ?? issue.label}
    </span>
  );
}
