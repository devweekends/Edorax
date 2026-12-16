"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Building2, CheckCircle2, Clock, GraduationCap, LogOut } from "lucide-react";
import { LocalDate } from "@/components/classes/local-date";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { organizationErrorText } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import type { LearnerOrganizationTraining } from "@/shared/api/learner-org-training";

function getStatus(org: LearnerOrganizationTraining) {
  if (org.overdueCount > 0) {
    return {
      label: `${org.overdueCount} overdue`,
      className: "border-destructive/30 bg-destructive/10 text-destructive",
      icon: AlertCircle,
    };
  }
  if (org.dueSoonCount > 0) {
    return {
      label: `${org.dueSoonCount} due soon`,
      className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
      icon: Clock,
    };
  }
  if (org.completionPercent >= 100) {
    return {
      label: "Completed",
      className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      icon: CheckCircle2,
    };
  }
  return {
    label: "On track",
    className: "border-[#2434E0]/25 bg-[#2434E0]/10 text-[#2434E0] dark:text-[#93A3FF]",
    icon: CheckCircle2,
  };
}

export function MyClassesOrgBanner({
  organizations,
  viewerId,
}: {
  organizations: LearnerOrganizationTraining[];
  viewerId: string;
}) {
  const router = useRouter();
  const [confirmOrgId, setConfirmOrgId] = useState<string | null>(null);
  const [leavingOrgId, setLeavingOrgId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (organizations.length === 0) return null;

  async function handleLeave(orgId: string) {
    setLeavingOrgId(orgId);
    setError(null);
    try {
      await apiFetch(`/api/v1/organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(viewerId)}`, {
        method: "DELETE",
      });
      setConfirmOrgId(null);
      router.refresh();
    } catch (err) {
      setError(organizationErrorText(err));
      setLeavingOrgId(null);
    }
  }

  return (
    <section aria-label="Your academies and organizations" className="space-y-3">
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      {organizations.map((org) => {
        const isCompany = org.type === "COMPANY";
        const status = getStatus(org);
        const StatusIcon = status.icon;
        const pct = Math.max(0, Math.min(100, org.completionPercent));
        const isConfirming = confirmOrgId === org.id;
        const isLeaving = leavingOrgId === org.id;

        return (
          <div
            key={org.id}
            className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3.5">
              <div
                aria-hidden
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#2434E0] text-white"
              >
                {isCompany ? <Building2 className="size-5" /> : <GraduationCap className="size-5" />}
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
                    {org.name}
                  </h2>
                  <span className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {isCompany ? "Company training" : "Academy"}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                      status.className,
                    )}
                  >
                    <StatusIcon className="size-3" aria-hidden />
                    <span>{status.label}</span>
                  </span>
                </div>

                <div className="flex max-w-md items-center gap-3">
                  <div
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-label={`${org.name} completion`}
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div className="h-full rounded-full bg-[#2434E0]" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">{pct}%</span>
                </div>

                <p className="text-xs text-muted-foreground">
                  {org.classes.length} {isCompany ? (org.classes.length === 1 ? "team" : "teams") : org.classes.length === 1 ? "class" : "classes"}
                  {org.nextDueAt ? (
                    <>
                      {" "}
                      · Next due{org.nextDueTitle ? ` (${org.nextDueTitle})` : ""}:{" "}
                      <span className="font-medium text-foreground">
                        <LocalDate iso={org.nextDueAt} />
                      </span>
                    </>
                  ) : null}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {org.resumeHref ? (
                <Link
                  href={org.resumeHref}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#2434E0] px-3.5 text-sm font-medium text-white transition-colors hover:bg-[#2434E0]/90"
                >
                  <span>{isCompany ? "Resume training" : "Continue course"}</span>
                  <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              ) : null}

              {org.role === "LEARNER" ? (
                isConfirming ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={isLeaving}
                      onClick={() => handleLeave(org.id)}
                    >
                      {isLeaving ? "Leaving..." : "Confirm leave"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isLeaving}
                      onClick={() => setConfirmOrgId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-9 gap-1.5 text-muted-foreground hover:text-destructive"
                    onClick={() => setConfirmOrgId(org.id)}
                  >
                    <LogOut className="size-3.5" aria-hidden />
                    <span>Leave</span>
                  </Button>
                )
              ) : null}
            </div>
          </div>
        );
      })}
    </section>
  );
}
