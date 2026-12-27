"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

export function JoinRequestStatus({ organizationId, status }: { organizationId: string; status: "PENDING" | "REJECTED" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function retry() {
    setBusy(true); setError(null);
    try {
      await apiFetch(`/api/v1/organizations/${encodeURIComponent(organizationId)}/join-request`, { method: "POST" });
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not request access."); }
    finally { setBusy(false); }
  }
  return <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{status === "PENDING" ? "Pending approval" : "Request was declined"}{status === "REJECTED" ? <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void retry()}>{busy ? "Sending…" : "Request again"}</Button> : null}{error ? <span role="alert" className="text-destructive">{error}</span> : null}</span>;
}
