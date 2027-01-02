// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
import type { AiInterviewTurn } from "../blocks/ai-interview/schema";
import { z } from "zod";

export const interviewCatalog = z.strictObject({
  tracks: z.array(z.strictObject({
    id: z.string().min(1),
    slug: z.string(),
    name: z.string(),
    description: z.string(),
    durationSeconds: z.int32().positive(),
    inactivityTimeoutSeconds: z.int32().positive(),
    topics: z.array(z.string()),
  })),
});
export type InterviewTrackView = z.infer<typeof interviewCatalog>["tracks"][number];

export const startAttemptBody = z.union([
  z.strictObject({ trackId: z.string().min(1).max(100), requestId: z.uuid(), creditCost: z.int32().positive().optional() }),
  z.strictObject({ assignedInterviewId: z.string().min(1).max(100), requestId: z.uuid(), creditCost: z.int32().positive().optional() }),
  z.strictObject({ customTopic: z.string().trim().min(2).max(160), requestId: z.uuid(), creditCost: z.int32().positive().optional() }),
]);
export const attemptParams = z.object({ id: z.string().min(1).max(100) });
export type StartAttempt = z.infer<typeof startAttemptBody>;
export type AttemptView = {
  id: string;
  trackId: string | null;
  assignedInterviewId?: string | null;
  customTopic?: string | null;
  status: "ACTIVE" | "FINISHED" | "ABANDONED";
  reason: string | null;
  durationSeconds: number;
  inactivitySeconds: number;
  expiresAt: number;
  serverTime: number;
  transcript: AiInterviewTurn[];
};

export const audioPacket = z.strictObject({
  connection: z.uuid(),
  sequence: z.int32().nonnegative(),
  pcm: z.string().max(96000).base64().optional(),
});
export type AudioPacket = z.infer<typeof audioPacket>;
export type VoiceFrame = {
  audio: string[];
  listening: boolean;
  attempt: AttemptView;
};

export type InterviewAccessView = {
  creditOffer?: { cost: number; balance: number };
  canStartTracks: boolean;
  keySource: "byok" | "platform" | "none";
  hasOwnKey: boolean;
  isPaidLearner: boolean;
  hasPathmentAssignment: boolean;
  platformConfigured: boolean;
  dailyLimit: number | null;
  remainingToday: number | null;
};

export function pairInterviewAnswers(turns: readonly AiInterviewTurn[]) {
  const pairs: { answer: number; question: string; response: string }[] = [];
  let question = "";
  for (const turn of turns) {
    const content = turn.content.trim();
    if (!content) continue;
    if (turn.role === "interviewer") {
      question = content;
    } else if (question) {
      pairs.push({ answer: pairs.length + 1, question, response: content });
      question = "";
    } else if (pairs.length) {
      pairs[pairs.length - 1].response += " " + content;
    }
  }
  return pairs;
}
