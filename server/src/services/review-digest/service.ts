import { prisma } from "../../db/prisma.js";
import type {
  ReviewDigestItemCount,
  ReviewDigestSendNowResult,
  ReviewDigestSettings,
  ReviewDigestSettingsUpdate,
} from "../../shared/api/review-digest.js";
import { dayKeyToDate, startOfLocalDay } from "../../shared/lib/local-date.js";
import { BadRequestError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { emailConfigured, sendEmail } from "../email/send.js";
import { learnerTimeZone } from "../learner/time-zone.js";
import { loadReviewDigestCandidates } from "./candidates.js";
import { renderReviewDigestEmail } from "./render.js";
import {
  evaluateCadence,
  localClockParts,
  MIN_TEXT_LENGTH,
  MAX_CODE_LINES,
  nextIntervalDays,
  REMIND_SOONER_DAYS,
  selectDigestItems,
} from "./selection.js";
import { verifyReviewDigestToken } from "./tokens.js";
import type { ItemStateSnapshot, ReviewDigestJobResult } from "./types.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const VALID_COUNTS = new Set<number>([3, 5, 10]);

function normalizeItemCount(value: number | null | undefined): ReviewDigestItemCount {
  return value && VALID_COUNTS.has(value) ? (value as ReviewDigestItemCount) : 5;
}

function greetingFor(name: string | null | undefined, email: string): string {
  return name?.trim() || email.split("@")[0] || "there";
}

function toStateMap(
  rows: Array<{
    itemKey: string;
    reviewCount: number;
    lastSentAt: Date | null;
    nextDueAt: Date | null;
    discardedAt: Date | null;
  }>,
): Map<string, ItemStateSnapshot> {
  return new Map(
    rows.map((r) => [
      r.itemKey,
      { reviewCount: r.reviewCount, lastSentAt: r.lastSentAt, nextDueAt: r.nextDueAt, discardedAt: r.discardedAt },
    ]),
  );
}

function countEligibleCandidates(
  candidates: Awaited<ReturnType<typeof loadReviewDigestCandidates>>,
  states: ReadonlyMap<string, ItemStateSnapshot>,
): number {
  let count = 0;
  for (const c of candidates) {
    if (states.get(c.itemKey)?.discardedAt) continue;
    if (c.kind === "highlight") {
      if (c.body.trim().length < MIN_TEXT_LENGTH && (c.note?.trim().length ?? 0) < MIN_TEXT_LENGTH) continue;
    } else if (c.kind === "code") {
      const trimmed = c.body.trim();
      if (trimmed.length < MIN_TEXT_LENGTH || trimmed.split(/\r?\n/).length > MAX_CODE_LINES) continue;
    } else if (c.body.trim().length < MIN_TEXT_LENGTH) {
      continue;
    }
    count += 1;
  }
  return count;
}

/** Reads the learner's Review Digest preferences along with their timezone and eligible note count. */
export async function getReviewDigestSettings(userId: string): Promise<ReviewDigestSettings> {
  const [pref, timezone] = await Promise.all([
    prisma.reviewDigestPreference.findUnique({ where: { userId } }),
    learnerTimeZone(userId),
  ]);
  const includeCode = pref?.includeCode ?? false;
  const [candidates, states] = await Promise.all([
    loadReviewDigestCandidates(userId, { includeCode }),
    prisma.reviewDigestItemState.findMany({
      where: { userId },
      select: { itemKey: true, reviewCount: true, lastSentAt: true, nextDueAt: true, discardedAt: true },
    }),
  ]);

  return {
    frequency: pref?.frequency ?? "WEEKLY",
    itemsPerEmail: normalizeItemCount(pref?.itemsPerEmail),
    sendHourLocal: pref?.sendHourLocal ?? 8,
    includeCode,
    timezone,
    lastSentAt: pref?.lastSentAt?.toISOString() ?? null,
    pausedAt: pref?.pausedAt?.toISOString() ?? null,
    eligibleCount: countEligibleCandidates(candidates, toStateMap(states)),
  };
}

/** Updates a learner's Review Digest preferences and clears any inactivity pause when resuming. */
export async function updateReviewDigestSettings(
  userId: string,
  update: ReviewDigestSettingsUpdate,
): Promise<ReviewDigestSettings> {
  const clearPause = update.resume === true || (update.frequency !== undefined && update.frequency !== "OFF");
  await prisma.reviewDigestPreference.upsert({
    where: { userId },
    create: {
      userId,
      frequency: update.frequency ?? "WEEKLY",
      itemsPerEmail: update.itemsPerEmail ?? 5,
      sendHourLocal: update.sendHourLocal ?? 8,
      includeCode: update.includeCode ?? false,
      pausedAt: null,
    },
    update: {
      ...(update.frequency !== undefined ? { frequency: update.frequency } : {}),
      ...(update.itemsPerEmail !== undefined ? { itemsPerEmail: update.itemsPerEmail } : {}),
      ...(update.sendHourLocal !== undefined ? { sendHourLocal: update.sendHourLocal } : {}),
      ...(update.includeCode !== undefined ? { includeCode: update.includeCode } : {}),
      ...(clearPause ? { pausedAt: null } : {}),
    },
  });
  return getReviewDigestSettings(userId);
}

/** Sends an immediate preview digest without advancing the learner's spaced-repetition state. */
export async function sendReviewDigestPreview(userId: string): Promise<ReviewDigestSendNowResult> {
  if (!emailConfigured()) {
    throw new BadRequestError("Email sending is not configured on this server.");
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      emailVerified: true,
      reviewDigestPreference: true,
    },
  });
  if (!user || !user.emailVerified) {
    throw new BadRequestError("Verify your email address before sending a digest.");
  }
  const pref = user.reviewDigestPreference;
  const includeCode = pref?.includeCode ?? false;
  const count = normalizeItemCount(pref?.itemsPerEmail);
  const [candidates, states] = await Promise.all([
    loadReviewDigestCandidates(userId, { includeCode }),
    prisma.reviewDigestItemState.findMany({
      where: { userId },
      select: { itemKey: true, reviewCount: true, lastSentAt: true, nextDueAt: true, discardedAt: true },
    }),
  ]);
  const selected = selectDigestItems(candidates, toStateMap(states), {
    count,
    now: new Date(),
    force: true,
  });
  if (selected.length === 0) {
    throw new BadRequestError("Save a highlight, section note, or reflection first so we have something to send.");
  }

  const rendered = await renderReviewDigestEmail({
    userId: user.id,
    recipientName: greetingFor(user.name, user.email),
    items: selected,
    frequency: pref?.frequency ?? "WEEKLY",
    sendHourLocal: pref?.sendHourLocal ?? 8,
  });
  const res = await sendEmail({
    to: user.email,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    headers: rendered.headers,
  });
  if (!res.sent) {
    throw new BadRequestError("Could not send your review email right now. Please try again.");
  }
  return { sent: true, itemCount: selected.length, id: res.id };
}

/** Handles one-click unsubscribe, discard, or remind-sooner links embedded in review emails. */
export async function applyReviewDigestAction(
  token: string,
  now = new Date(),
): Promise<{
  ok: boolean;
  action?: "unsubscribe" | "discard" | "sooner";
  title: string;
  message: string;
}> {
  const claims = verifyReviewDigestToken(token, now.getTime());
  if (!claims) {
    return {
      ok: false,
      title: "This link is no longer valid",
      message: "The review email link has expired or could not be verified. You can update digest preferences in your settings.",
    };
  }

  if (claims.act === "unsubscribe") {
    await prisma.reviewDigestPreference.upsert({
      where: { userId: claims.uid },
      create: { userId: claims.uid, frequency: "OFF", pausedAt: null },
      update: { frequency: "OFF", pausedAt: null },
    });
    return {
      ok: true,
      action: "unsubscribe",
      title: "Review emails turned off",
      message: "You won't receive Edorax Review digests anymore. You can turn them back on anytime in Review email settings.",
    };
  }

  if (claims.act === "discard" && claims.key) {
    await prisma.reviewDigestItemState.upsert({
      where: { userId_itemKey: { userId: claims.uid, itemKey: claims.key } },
      create: { userId: claims.uid, itemKey: claims.key, discardedAt: now },
      update: { discardedAt: now },
    });
    return {
      ok: true,
      action: "discard",
      title: "Note muted from future digests",
      message: "We won't include this note in future Edorax Review emails. It stays saved in your notebook.",
    };
  }

  if (claims.act === "sooner" && claims.key) {
    const nextDue = new Date(now.getTime() + REMIND_SOONER_DAYS * DAY_MS);
    await prisma.reviewDigestItemState.upsert({
      where: { userId_itemKey: { userId: claims.uid, itemKey: claims.key } },
      create: { userId: claims.uid, itemKey: claims.key, reviewCount: 0, nextDueAt: nextDue },
      update: { reviewCount: 0, nextDueAt: nextDue, discardedAt: null },
    });
    return {
      ok: true,
      action: "sooner",
      title: "Scheduled to return sooner",
      message: "We reset this note's interval so it comes back sooner in an upcoming Edorax Review email.",
    };
  }

  return {
    ok: false,
    title: "Action not recognized",
    message: "Please manage your Edorax Review settings from your account.",
  };
}

/**
 * Hourly scheduler entrypoint: evaluates learners with notes who have not opted out, honors local
 * send hour, frequency, inactivity decay, same-day anti-stacking, and spaced item selection.
 */
export async function runReviewDigestJob(now: Date = new Date()): Promise<ReviewDigestJobResult> {
  if (!emailConfigured()) {
    return { evaluated: 0, sent: 0, paused: 0, skipped: { "no-api-key": 1 } };
  }

  const learners = await prisma.user.findMany({
    where: {
      emailVerified: { not: null },
      suspendedAt: null,
      OR: [
        { reviewDigestPreference: { is: null } },
        { reviewDigestPreference: { is: { frequency: { not: "OFF" }, pausedAt: null } } },
      ],
      AND: [
        {
          OR: [
            { highlights: { some: {} } },
            { headingNotes: { some: {} } },
            { responses: { some: { status: { not: "DRAFT" } } } },
            { enrollments: { some: { chapterProgress: { some: {} } } } },
          ],
        },
      ],
    },
    select: {
      id: true,
      email: true,
      name: true,
      weeklyGoalReminderSentOn: true,
      profile: { select: { timezone: true } },
      appActivity: { select: { lastActiveAt: true } },
      reviewDigestPreference: {
        select: {
          frequency: true,
          itemsPerEmail: true,
          sendHourLocal: true,
          includeCode: true,
          lastSentLocalDay: true,
          pausedAt: true,
        },
      },
    },
  });

  const skipped: Record<string, number> = {};
  const bumpSkip = (reason: string) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
  };

  let sent = 0;
  let paused = 0;

  for (const user of learners) {
    const pref = user.reviewDigestPreference;
    const frequency = pref?.frequency ?? "WEEKLY";
    const sendHourLocal = pref?.sendHourLocal ?? 8;
    const includeCode = pref?.includeCode ?? false;
    const itemsPerEmail = normalizeItemCount(pref?.itemsPerEmail);
    const timeZone = user.profile?.timezone ?? "UTC";

    const preliminary = evaluateCadence({
      now,
      timeZone,
      frequency,
      sendHourLocal,
      lastSentLocalDay: pref?.lastSentLocalDay ?? null,
      pausedAt: pref?.pausedAt ?? null,
      lastActiveAt: user.appActivity?.lastActiveAt ?? null,
      reminderSentToday: false,
    });

    if (!preliminary.send) {
      if (preliminary.reason === "auto-pause-inactive") {
        await prisma.reviewDigestPreference.upsert({
          where: { userId: user.id },
          create: { userId: user.id, frequency, itemsPerEmail, sendHourLocal, includeCode, pausedAt: now },
          update: { pausedAt: now },
        });
        paused += 1;
      }
      bumpSkip(preliminary.reason);
      continue;
    }

    const clock = localClockParts(now, timeZone);
    const localDayStart = startOfLocalDay(clock.dayKey, timeZone);
    const utcTodayDate = dayKeyToDate(now.toISOString().slice(0, 10));
    const recentStudyReminder = await prisma.studyReminderLog.findFirst({
      where: { userId: user.id, sentAt: { gte: localDayStart } },
      select: { id: true },
    });
    const goalReminderToday =
      Boolean(user.weeklyGoalReminderSentOn) && user.weeklyGoalReminderSentOn!.getTime() >= utcTodayDate.getTime();

    if (recentStudyReminder || goalReminderToday) {
      bumpSkip("reminder-stacked");
      continue;
    }

    const [candidates, stateRows] = await Promise.all([
      loadReviewDigestCandidates(user.id, { includeCode }),
      prisma.reviewDigestItemState.findMany({
        where: { userId: user.id },
        select: { itemKey: true, reviewCount: true, lastSentAt: true, nextDueAt: true, discardedAt: true },
      }),
    ]);

    const stateMap = toStateMap(stateRows);
    const selected = selectDigestItems(candidates, stateMap, { count: itemsPerEmail, now, force: false });
    if (selected.length === 0) {
      bumpSkip("too-few-items");
      continue;
    }

    // Ensure preference row exists, then atomically claim today's local day so concurrent runners cannot double-send.
    await prisma.reviewDigestPreference.upsert({
      where: { userId: user.id },
      create: { userId: user.id, frequency, itemsPerEmail, sendHourLocal, includeCode },
      update: {},
    });
    const claim = await prisma.reviewDigestPreference.updateMany({
      where: {
        userId: user.id,
        pausedAt: null,
        frequency: { not: "OFF" },
        OR: [{ lastSentLocalDay: null }, { lastSentLocalDay: { not: clock.dayKey } }],
      },
      data: { lastSentLocalDay: clock.dayKey },
    });
    if (claim.count === 0) {
      bumpSkip("already-claimed");
      continue;
    }

    try {
      const rendered = await renderReviewDigestEmail({
        userId: user.id,
        recipientName: greetingFor(user.name, user.email),
        items: selected,
        frequency: preliminary.effectiveFrequency,
        sendHourLocal,
        now,
      });

      const res = await sendEmail({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        headers: rendered.headers,
        idempotencyKey: `review-digest:${user.id}:${clock.dayKey}`,
      });

      if (res.sent) {
        await prisma.$transaction([
          prisma.reviewDigestPreference.update({
            where: { userId: user.id },
            data: { lastSentAt: now },
          }),
          ...selected.map((item) => {
            const prior = stateMap.get(item.itemKey);
            const nextCount = (prior?.reviewCount ?? 0) + 1;
            const nextDueAt = new Date(now.getTime() + nextIntervalDays(nextCount) * DAY_MS);
            return prisma.reviewDigestItemState.upsert({
              where: { userId_itemKey: { userId: user.id, itemKey: item.itemKey } },
              create: {
                userId: user.id,
                itemKey: item.itemKey,
                reviewCount: nextCount,
                lastSentAt: now,
                nextDueAt,
              },
              update: {
                reviewCount: nextCount,
                lastSentAt: now,
                nextDueAt,
              },
            });
          }),
        ]);
        sent += 1;
        continue;
      }
      logger.warn({ userId: user.id, reason: res.reason }, "[jobs] review digest not sent");
    } catch (error) {
      logger.error({ userId: user.id, err: error }, "[jobs] review digest failed");
    }

    // Roll back the daily claim so a later run can retry delivery.
    await prisma.reviewDigestPreference.updateMany({
      where: { userId: user.id, lastSentLocalDay: clock.dayKey },
      data: { lastSentLocalDay: pref?.lastSentLocalDay ?? null },
    });
    bumpSkip("send-failed");
  }

  return { evaluated: learners.length, sent, paused, skipped };
}
