import { prisma } from "../db/prisma.js";
import { Prisma } from "../generated/prisma/index.js";
import type {
  SaveVisualLabProgressBody,
  SaveVisualLabProgressResponse,
  VisualLabProgressDetail,
  VisualLabProgressSummary,
} from "../shared/api/visual-labs.js";
import { VISUAL_LAB_SNAPSHOT_MAX_BYTES } from "../shared/api/visual-labs.js";
import { xpKeys } from "../shared/gamification/xp.js";
import { isLabSlug } from "../shared/lab/slugs.js";
import { BadRequestError, NotFoundError } from "../utils/errors.js";
import { awardXp } from "./gamification/xp.js";

type SummaryRow = {
  labSlug: string;
  passed: boolean;
  checksPassed: number;
  checksTotal: number;
  passedAt: Date | null;
  updatedAt: Date;
};

type DetailRow = SummaryRow & {
  designSnapshot: Prisma.JsonValue | null;
};

function toSummary(row: SummaryRow): VisualLabProgressSummary {
  return {
    labSlug: row.labSlug,
    passed: row.passed,
    checksPassed: row.checksPassed,
    checksTotal: row.checksTotal,
    passedAt: row.passedAt ? row.passedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDetail(row: DetailRow): VisualLabProgressDetail {
  return {
    ...toSummary(row),
    designSnapshot: row.designSnapshot ?? null,
  };
}

/** Progress summary for every visual lab the learner has attempted, keyed by slug. */
export async function listVisualLabProgress(userId: string): Promise<Record<string, VisualLabProgressSummary>> {
  const rows = await prisma.visualLabProgress.findMany({
    where: { userId },
    select: {
      labSlug: true,
      passed: true,
      checksPassed: true,
      checksTotal: true,
      passedAt: true,
      updatedAt: true,
    },
  });
  return Object.fromEntries(rows.map((row) => [row.labSlug, toSummary(row)]));
}

/** Saved progress and design snapshot for one visual lab, or null when never attempted. */
export async function getVisualLabProgress(userId: string, slug: string): Promise<VisualLabProgressDetail | null> {
  if (!isLabSlug(slug)) {
    throw new NotFoundError("Unknown visual lab");
  }
  const row = await prisma.visualLabProgress.findUnique({
    where: { userId_labSlug: { userId, labSlug: slug } },
    select: {
      labSlug: true,
      passed: true,
      checksPassed: true,
      checksTotal: true,
      designSnapshot: true,
      passedAt: true,
      updatedAt: true,
    },
  });
  return row ? toDetail(row) : null;
}

/**
 * Records a visual lab check run and optional design snapshot.
 * Passing status is sticky once earned so later experiments never wipe a completed badge.
 * First pass awards XP once through the existing XP ledger.
 */
export async function saveVisualLabProgress(
  userId: string,
  slug: string,
  input: SaveVisualLabProgressBody
): Promise<SaveVisualLabProgressResponse> {
  if (!isLabSlug(slug)) {
    throw new BadRequestError("Unknown visual lab");
  }
  if (input.designSnapshot !== undefined && input.designSnapshot !== null) {
    const encoded = JSON.stringify(input.designSnapshot);
    if (encoded === undefined || Buffer.byteLength(encoded, "utf8") > VISUAL_LAB_SNAPSHOT_MAX_BYTES) {
      throw new BadRequestError("Design snapshot is too large");
    }
  }

  const nowPassed = input.passed && input.checksTotal > 0 && input.checksPassed >= input.checksTotal;
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.visualLabProgress.findUnique({
      where: { userId_labSlug: { userId, labSlug: slug } },
      select: {
        passed: true,
        checksPassed: true,
        checksTotal: true,
        passedAt: true,
      },
    });

    const passed = Boolean(existing?.passed || nowPassed);
    const passedAt = existing?.passedAt ?? (nowPassed ? now : null);
    const checksTotal = existing?.passed ? Math.max(existing.checksTotal, input.checksTotal) : input.checksTotal;
    const checksPassed = existing?.passed
      ? Math.max(existing.checksPassed, input.checksPassed)
      : Math.min(input.checksPassed, checksTotal);

    const snapshotCreate: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput | undefined =
      input.designSnapshot === undefined
        ? undefined
        : input.designSnapshot === null
          ? Prisma.DbNull
          : (input.designSnapshot as Prisma.InputJsonValue);

    const row = await tx.visualLabProgress.upsert({
      where: { userId_labSlug: { userId, labSlug: slug } },
      create: {
        userId,
        labSlug: slug,
        passed,
        checksPassed,
        checksTotal,
        passedAt,
        ...(snapshotCreate !== undefined ? { designSnapshot: snapshotCreate } : {}),
      },
      update: {
        passed,
        checksPassed,
        checksTotal,
        passedAt,
        ...(snapshotCreate !== undefined ? { designSnapshot: snapshotCreate } : {}),
      },
      select: {
        labSlug: true,
        passed: true,
        checksPassed: true,
        checksTotal: true,
        designSnapshot: true,
        passedAt: true,
        updatedAt: true,
      },
    });

    const xpAwarded = nowPassed
      ? await awardXp(tx, {
          userId,
          enrollmentId: null,
          courseId: null,
          source: "visual_lab_passed",
          sourceKey: xpKeys.visualLab(slug),
          at: now,
        })
      : 0;

    return { progress: toDetail(row), xpAwarded };
  });
}
