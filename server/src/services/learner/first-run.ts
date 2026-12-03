import type { Prisma } from "../../generated/prisma/index.js";
import { prisma } from "../../db/prisma.js";
import type { FirstRunInput } from "../../shared/api/learner.js";
import { setWeeklyGoal } from "./weekly-goal.js";

/**
 * Save the first-run walkthrough. Finishing and skipping both mark it done, so the home screen
 * never shows it again. A daily pace picked on the plan screen becomes the learner's study goal.
 */
export async function saveFirstRun(userId: string, input: FirstRunInput): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { firstRun: input as Prisma.InputJsonValue, firstRunAt: new Date() },
  });
  if ("skipped" in input || !input.dailyMinutes) return;
  await setWeeklyGoal(userId, { period: "DAILY", kind: "MINUTES", target: input.dailyMinutes, note: "", dailyReminder: false });
}
