import { z } from "zod";
import { VISUAL_LAB_MAX_CHECKS, VISUAL_LAB_SNAPSHOT_MAX_BYTES } from "../shared/api/visual-labs.js";

function fitsSnapshotLimit(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  try {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) return false;
    return Buffer.byteLength(encoded, "utf8") <= VISUAL_LAB_SNAPSHOT_MAX_BYTES;
  } catch {
    return false;
  }
}

/** PUT /visual-labs/progress/:slug */
export const saveVisualLabProgressBody = z
  .object({
    passed: z.boolean(),
    checksPassed: z.number().int().min(0).max(VISUAL_LAB_MAX_CHECKS),
    checksTotal: z.number().int().min(0).max(VISUAL_LAB_MAX_CHECKS),
    designSnapshot: z
      .unknown()
      .optional()
      .refine(fitsSnapshotLimit, `Design snapshot exceeds the ${VISUAL_LAB_SNAPSHOT_MAX_BYTES} byte limit.`),
  })
  .refine((data) => data.checksPassed <= data.checksTotal, {
    message: "checksPassed cannot exceed checksTotal.",
    path: ["checksPassed"],
  });

export type SaveVisualLabProgressInput = z.infer<typeof saveVisualLabProgressBody>;
