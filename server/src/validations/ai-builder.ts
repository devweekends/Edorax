import { z } from "zod";
import { env } from "../config/env.js";

const uuid = z.string().uuid();

export const builderIdParams = z.object({ id: uuid });
export const builderGateParams = z.object({ id: uuid, gateId: uuid });

/** Sources sent as JSON (links and pasted text). Files arrive as multipart and are checked by the engine. */
export const builderSourcesBody = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  urls: z.array(z.string().trim().url().max(2000)).max(10).default([]),
  inline: z
    .array(z.object({ title: z.string().trim().min(1).max(200), text: z.string().min(1).max(500_000) }))
    .max(10)
    .default([]),
});

export const builderIntakeBody = z.object({
  topic: z.string().trim().min(2).max(4000),
  grounding: z.enum(["open", "hybrid", "strict"]).default("open"),
  sourceSetId: uuid.optional(),
  knowledgeBaseIds: z.array(uuid).max(10).default([]),
});

export const builderMessageBody = z.object({ text: z.string().trim().min(1).max(20_000) });

export const builderLaunchBody = z.object({
  budgetUsd: z.number().positive().refine((value) => value <= env.AI_BUILDER_MAX_BUDGET_USD, {
    message: `The budget for one course is at most $${env.AI_BUILDER_MAX_BUDGET_USD}.`,
  }),
  approvePlans: z.boolean().default(true),
  maxRounds: z.number().int().min(0).max(3).default(2),
});

export const builderGateBody = z.object({
  decision: z.enum(["approve", "changes"]),
  feedback: z.string().trim().max(20_000).optional(),
  modules: z.record(z.string().regex(/^\d+$/), z.string().trim().min(1).max(20_000)).optional(),
  chapters: z.record(z.string().regex(/^\d+\.\d+$/), z.string().trim().min(1).max(20_000)).optional(),
});

export const builderEventsQuery = z.object({ after: z.coerce.number().int().min(0).default(0) });

/** A path inside a run's files. No leading slash, no "..", only the characters the engine writes. */
export const builderArtifactQuery = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/, "Use a path inside the course files.")
    .refine((value) => !value.split("/").some((part) => part === ".." || part === ""), "Use a path inside the course files."),
});

export const builderScopeQuery = z.object({ organizationId: z.string().trim().min(1).max(64).optional() });
