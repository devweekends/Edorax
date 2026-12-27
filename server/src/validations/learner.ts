import { z } from "zod";
import { STREAK_MILESTONES } from "../shared/lib/streak.js";
import { realNameSchema } from "../shared/lib/auth-validation.js";
import { REVIEW_DIGEST_FREQUENCIES } from "../shared/api/review-digest.js";

export const firstRunBody = z.union([
  z.object({ skipped: z.literal(true) }).strict(),
  z
    .object({
      occupation: z.enum(["STUDENT", "WORKING", "JOB_SEEKING", "OWN_BUSINESS"]),
      field: z.enum(["SOFTWARE", "BUSINESS", "DESIGN", "EDUCATION", "HEALTH", "OTHER"]),
      lookingFor: z.enum(["TECH", "SOFT_SKILLS", "CLOUD_DEVOPS"]).nullable(),
      level: z.enum(["NEW", "SOME", "WORK"]),
      dailyMinutes: z.union([z.literal(5), z.literal(10), z.literal(20)]).nullable().optional(),
    })
    .strict(),
]);

export const weeklyGoalBody = z.object({
  period: z.enum(["DAILY", "WEEKLY"]).optional().default("WEEKLY"),
  kind: z.enum(["SESSIONS", "CHAPTERS", "MINUTES"]),
  // Daily minutes presets go up to 20; weekly chapter/session targets stay within 50.
  target: z.number().int().min(1).max(120),
  note: z.string().trim().max(240).optional(),
  dailyReminder: z.boolean().optional(),
}).superRefine((val, ctx) => {
  if (val.kind !== "MINUTES" && val.target > 50) {
    ctx.addIssue({
      code: "custom",
      path: ["target"],
      message: "Weekly targets must be at most 50",
    });
  }
});

export const streakMilestoneParams = z.object({
  milestone: z.coerce
    .number()
    .refine((value): value is (typeof STREAK_MILESTONES)[number] => (STREAK_MILESTONES as readonly number[]).includes(value), {
      message: `Milestone must be one of ${STREAK_MILESTONES.join(", ")}`,
    }),
});

export const profileBody = z.object({
  name: realNameSchema,
  timezone: z.string().trim().min(1, "Timezone is required").max(64),
  skills: z.array(z.string().trim().min(1).max(60)).max(30),
});

export const instructorAccessRequestBody = z.object({ message: z.string().trim().max(500).optional() });

export const gamificationPreferencesBody = z
  .object({ hidden: z.boolean().optional(), leaderboardOptIn: z.boolean().optional() })
  .refine((body) => body.hidden !== undefined || body.leaderboardOptIn !== undefined, {
    message: "Set hidden or leaderboardOptIn",
  });

export const leaderboardQuery = z.object({ courseId: z.string().trim().min(1).max(64) });

export const publicProfileBody = z.object({
  profilePublic: z.boolean().optional(),
  headline: z.string().trim().max(120).nullable().optional(),
  learningInPublic: z.boolean().optional(),
});

export const rewardsActiveBody = z.object({ rewardId: z.string().trim().min(1).max(64).nullable().optional() });

// The hub page sends all three params explicitly; the controller defaults the scope to global
// (the league board) and only needs courseId when scope=course.
export const leaderboardHubQuery = z.object({
  category: z.enum(["weekly_xp", "all_time_xp", "speed", "streak"]).optional().default("weekly_xp"),
  scope: z.enum(["course", "global"]).optional(),
  courseId: z.string().trim().min(1).max(64).optional(),
});

export type LeaderboardHubQuery = z.infer<typeof leaderboardHubQuery>;

export const tutorPersonalizationProfileBody = z.object({
  instructions: z.string().trim().max(500).optional().default(""),
  role: z.string().trim().max(120).optional().default(""),
  analogyDomain: z.string().trim().max(100).optional().default(""),
  learningGoal: z.string().trim().max(160).optional().default(""),
  languagePreference: z.string().trim().max(80).optional().default(""),
  customNotes: z.array(z.string().trim().min(1).max(160)).max(8).optional().default([]),
  useEdoraxSignals: z.boolean().optional(),
});
export type TutorPersonalizationProfileBody = z.infer<typeof tutorPersonalizationProfileBody>;

export const tutorMasteryOutcomeBody = z.object({
  topic: z.string().trim().min(1).max(80),
  correct: z.boolean(),
  confidence: z.enum(["guess", "unsure", "certain"]).optional(),
  misconception: z.string().trim().max(220).optional(),
});
export type TutorMasteryOutcomeBody = z.infer<typeof tutorMasteryOutcomeBody>;

const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const tutorBookmarkBody = z.object({
  chapterId: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/, "Invalid chapterId")
    .refine((value) => !FORBIDDEN_OBJECT_KEYS.has(value), "Invalid chapterId"),
  sentenceIndex: z.number().int().min(0).max(5000),
  totalSentences: z.number().int().min(1).max(5000),
});
export type TutorBookmarkBody = z.infer<typeof tutorBookmarkBody>;
export const reviewDigestUpdateBody = z
  .object({
    frequency: z.enum(REVIEW_DIGEST_FREQUENCIES).optional(),
    itemsPerEmail: z.union([z.literal(3), z.literal(5), z.literal(10)]).optional(),
    sendHourLocal: z.number().int().min(0).max(23).optional(),
    includeCode: z.boolean().optional(),
    resume: z.boolean().optional(),
  })
  .strict();
