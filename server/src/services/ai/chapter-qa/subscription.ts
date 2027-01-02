import { AppError } from "../../../utils/errors.js";
import { lessonWasMetered } from "../../learning-subscription.js";
import { resolveQaProvider, type ResolvedQaProvider } from "./provider.js";

// Use the reservation's debit as the decision even if the period expires during generation.
export async function lessonProvider(
  userId: string,
  reservation: string,
  client: Parameters<typeof resolveQaProvider>[0]
): Promise<ResolvedQaProvider | null> {
  if (!(await lessonWasMetered(userId, reservation))) return resolveQaProvider(client);
  const { loadAiKeyForUse } = await import("../credentials.js");
  try {
    return { kind: "chat", ...(await loadAiKeyForUse(userId)) };
  } catch {
    throw new AppError("Check your saved AI key in Settings to use lesson AI.", 403, "LESSON_KEY_REQUIRED");
  }
}
