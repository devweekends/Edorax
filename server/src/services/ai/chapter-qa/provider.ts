import Anthropic from "@anthropic-ai/sdk";
import { env } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import { AppError } from "../../../utils/errors.js";
import { parseEncryptionKey } from "../credential-crypto.js";
import { loadAiKeyForUse } from "../credentials.js";
import {
  AiError,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_INTERVIEW_MODEL,
  type AiProviderName,
} from "../openrouter.js";

const REQUEST_TIMEOUT_MS = 30_000;

let sharedClient: Anthropic | null = null;
export function anthropicClient(): Anthropic {
  sharedClient ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: REQUEST_TIMEOUT_MS, maxRetries: 1 });
  return sharedClient;
}

export type ResolvedQaProvider =
  | { kind: "anthropic"; client: Pick<Anthropic, "messages"> }
  | { kind: "chat"; provider: AiProviderName; apiKey: string; model: string };

/**
 * Picks the active platform provider for chapter Q&A and practice quizzes:
 * explicit test client / Anthropic first, then OpenRouter, then Gemini.
 */
export function resolveQaProvider(client?: Pick<Anthropic, "messages">): ResolvedQaProvider | null {
  if (client) return { kind: "anthropic", client };
  if (env.ANTHROPIC_API_KEY) return { kind: "anthropic", client: anthropicClient() };
  if (env.OPENROUTER_API_KEY) {
    return {
      kind: "chat",
      provider: "OPENROUTER",
      apiKey: env.OPENROUTER_API_KEY,
      model: env.LEARNER_QA_OPENROUTER_MODEL ?? env.OPENROUTER_REVIEW_MODEL ?? DEFAULT_INTERVIEW_MODEL,
    };
  }
  if (env.GEMINI_API_KEY) {
    return {
      kind: "chat",
      provider: "GEMINI",
      apiKey: env.GEMINI_API_KEY,
      model: env.LEARNER_QA_GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
    };
  }
  return null;
}

/** HTTP status of a provider failure, safe to log without leaking raw provider error text. */
export function upstreamErrorStatus(error: unknown): number | undefined {
  if (error instanceof Anthropic.APIError) return error.status;
  if (error instanceof AiError) return error.statusCode;
  return undefined;
}


/** Who pays for a Tutor request, and the provider that answers it. */
export type TutorAccess = { provider: ResolvedQaProvider; ownKey: boolean };

type TutorKeyDeps = { client?: Pick<Anthropic, "messages">; encryptionKey?: Buffer | null };

function keyEncryption(deps: TutorKeyDeps): Buffer | null {
  return deps.encryptionKey !== undefined ? deps.encryptionKey : parseEncryptionKey(env.AI_KEY_ENCRYPTION_KEY);
}

/** Whether learners can save their own key on this server. */
export function ownKeysSupported(deps: TutorKeyDeps = {}): boolean {
  return keyEncryption(deps) !== null;
}

/** Whether this learner saved a key. Does not decrypt it. */
export async function hasOwnTutorKey(userId: string, deps: TutorKeyDeps = {}): Promise<boolean> {
  if (!ownKeysSupported(deps)) return false;
  return Boolean(await prisma.aiCredential.findUnique({ where: { userId }, select: { id: true } }));
}

/** The learner's own saved key first, then the platform's. Null when neither exists. */
export async function resolveTutorAccess(userId: string, deps: TutorKeyDeps = {}): Promise<TutorAccess | null> {
  if (!deps.client && (await hasOwnTutorKey(userId, deps))) {
    const saved = await loadAiKeyForUse(userId, { encryptionKey: keyEncryption(deps) });
    return { provider: { kind: "chat", ...saved }, ownKey: true };
  }
  const provider = resolveQaProvider(deps.client);
  return provider ? { provider, ownKey: false } : null;
}

/**
 * Whether the learner may read this failure as it is. Problems with their own key are theirs to fix, and those
 * messages are written for them. The same problems with the platform's key stay on the server.
 */
export function isLearnerFacing(error: unknown, ownKey: boolean): error is AppError {
  return error instanceof AppError && (ownKey || !(error instanceof AiError));
}
