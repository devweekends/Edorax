import "server-only";
import { serverApiFetch } from "@/lib/api-server";
import type { VisualLabProgressDetail, VisualLabProgressSummary } from "@/shared/api/visual-labs";

/** Saved visual lab progress per slug for the signed-in learner. Empty for visitors or when the API is unreachable. */
export async function loadVisualLabProgress(): Promise<Record<string, VisualLabProgressSummary>> {
  try {
    return (await serverApiFetch<{ progress: Record<string, VisualLabProgressSummary> }>("/api/v1/visual-labs/progress")).progress;
  } catch {
    return {};
  }
}

/**
 * Saved progress and design snapshot for one visual lab.
 * Returns signedIn=false for visitors (or when the API cannot be reached) so the lab stays playable without sign-in.
 */
export async function loadVisualLabDetail(
  slug: string
): Promise<{ signedIn: boolean; progress: VisualLabProgressDetail | null }> {
  try {
    const data = await serverApiFetch<{ progress: VisualLabProgressDetail | null }>(
      `/api/v1/visual-labs/progress/${encodeURIComponent(slug)}`
    );
    return { signedIn: true, progress: data.progress };
  } catch {
    return { signedIn: false, progress: null };
  }
}
