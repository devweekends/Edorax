// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Wire contract for saved visual lab progress and design snapshots.

export const VISUAL_LAB_SNAPSHOT_MAX_BYTES = 64 * 1024;
export const VISUAL_LAB_MAX_CHECKS = 200;

export interface VisualLabProgressSummary {
  labSlug: string;
  passed: boolean;
  checksPassed: number;
  checksTotal: number;
  passedAt: string | null;
  updatedAt: string;
}

export interface VisualLabProgressDetail extends VisualLabProgressSummary {
  designSnapshot: unknown | null;
}

export interface SaveVisualLabProgressBody {
  passed: boolean;
  checksPassed: number;
  checksTotal: number;
  designSnapshot?: unknown | null;
}

export interface SaveVisualLabProgressResponse {
  progress: VisualLabProgressDetail;
  xpAwarded: number;
}
