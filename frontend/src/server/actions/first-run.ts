"use server";

import type { FirstRunInput } from "@/shared/api/learner";
import { serverApiFetch } from "@/lib/api-server";

/** Save the walkthrough answers (or a skip). Never throws: a failed save must not block the learner. */
export async function saveFirstRun(input: FirstRunInput): Promise<{ ok: boolean }> {
  try {
    await serverApiFetch("/api/v1/learner/first-run", { method: "PUT", json: input });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
