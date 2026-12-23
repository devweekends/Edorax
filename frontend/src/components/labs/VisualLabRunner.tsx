"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { Lab, type VisualLabResult } from "@buildment/learning-ui/labs/Lab";
import { ApiError, apiFetch } from "@/lib/api-client";
import type { LabSlug } from "@/shared/lab/slugs";
import type { SaveVisualLabProgressResponse, VisualLabProgressDetail } from "@/shared/api/visual-labs";

interface VisualLabRunnerProps {
  slug: LabSlug;
  title: string;
  purpose: string;
  signedIn: boolean;
  initialProgress: VisualLabProgressDetail | null;
}

const PARTIAL_SAVE_DEBOUNCE_MS = 600;

/**
 * Standalone visual lab page header + board with server-backed progress and XP saving.
 * Renders a single unified header matching Edorax's Cobalt-on-Paper style with quiet inline status.
 */
export function VisualLabRunner({ slug, title, purpose, signedIn, initialProgress }: VisualLabRunnerProps) {
  const [progress, setProgress] = useState<VisualLabProgressDetail | null>(initialProgress);
  const [xpAwarded, setXpAwarded] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [failedResult, setFailedResult] = useState<VisualLabResult | null>(null);
  const [guestPassed, setGuestPassed] = useState(false);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRequestId = useRef(0);

  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  const persist = useCallback(
    async (result: VisualLabResult) => {
      const requestId = ++latestRequestId.current;
      setSaving(true);
      setFailedResult(null);
      try {
        const response = await apiFetch<SaveVisualLabProgressResponse>(
          `/api/v1/visual-labs/progress/${encodeURIComponent(slug)}`,
          {
            method: "PUT",
            json: {
              passed: result.allPass,
              checksPassed: result.passed,
              checksTotal: result.total,
              designSnapshot: result.designSnapshot ?? undefined,
            },
          }
        );
        if (requestId !== latestRequestId.current) return;
        setProgress(response.progress);
        if (response.xpAwarded > 0) {
          setXpAwarded((prev) => prev + response.xpAwarded);
        }
      } catch (err) {
        if (requestId !== latestRequestId.current) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          return;
        }
        setFailedResult(result);
      } finally {
        if (requestId === latestRequestId.current) {
          setSaving(false);
        }
      }
    },
    [slug]
  );

  const handleResult = useCallback(
    (result: VisualLabResult) => {
      if (result.total <= 0) return;
      if (!signedIn) {
        if (result.allPass) setGuestPassed(true);
        return;
      }
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
        debounceTimer.current = null;
      }
      if (result.allPass) {
        void persist(result);
        return;
      }
      debounceTimer.current = setTimeout(() => {
        debounceTimer.current = null;
        void persist(result);
      }, PARTIAL_SAVE_DEBOUNCE_MS);
    },
    [signedIn, persist]
  );

  const hasStatus =
    (signedIn && (progress !== null || saving || failedResult !== null || xpAwarded > 0)) || (!signedIn && guestPassed);

  return (
    <div>
      <header className="mt-2 mb-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h1 className="text-2xl leading-tight tracking-[-0.03em] text-foreground sm:text-3xl">{title}</h1>
          {hasStatus ? (
            <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              {signedIn ? (
                <>
                  {progress?.passed ? (
                    <span className="inline-flex items-center gap-1 font-bold text-ok">
                      <Check className="size-4 shrink-0" aria-hidden />
                      Passed
                    </span>
                  ) : progress && progress.checksTotal > 0 ? (
                    <span className="font-semibold text-foreground tabular-nums">
                      {progress.checksPassed}/{progress.checksTotal} checks
                    </span>
                  ) : null}
                  {xpAwarded > 0 ? (
                    <span className="rounded-sm bg-secondary px-2 py-0.5 text-xs font-bold text-primary tabular-nums">
                      +{xpAwarded} XP
                    </span>
                  ) : null}
                  {saving ? (
                    <span className="text-xs text-muted-foreground">Saving…</span>
                  ) : failedResult ? (
                    <span className="inline-flex items-center gap-2 text-xs text-destructive">
                      Save failed
                      <button
                        type="button"
                        onClick={() => void persist(failedResult)}
                        className="font-bold text-primary outline-none underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-yellow"
                      >
                        Retry
                      </button>
                    </span>
                  ) : progress ? (
                    <span className="text-xs text-muted-foreground">Saved</span>
                  ) : null}
                </>
              ) : (
                <span className="text-muted-foreground">
                  Passed ·{" "}
                  <Link
                    href={`/login?next=${encodeURIComponent(`/labs/visual/${slug}`)}`}
                    className="font-bold text-primary outline-none underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-yellow"
                  >
                    Sign in to save & earn XP
                  </Link>
                </span>
              )}
            </div>
          ) : null}
        </div>
        <p className="mt-1.5 max-w-3xl text-base text-muted-foreground">{purpose}</p>
      </header>

      <Lab
        key={slug}
        slug={slug}
        hideHeader
        initialSnapshot={initialProgress?.designSnapshot}
        onResult={handleResult}
      />
    </div>
  );
}
