// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
import { z } from "zod";
import { VOICE_MODES } from "./modes";

export const VOICE_LIMITS = {
  titleMax: 160,
  topicMax: 120,
  openingMax: 600,
  promptContextMax: 6000,
  turnTextMax: 2000,
  ttsTextMax: 600,
  /** One synced live turn, and the whole stored transcript of a session. */
  syncTurnMax: 4000,
  transcriptCharsMax: 60_000,
  minTurns: 2,
  maxTurns: 20,
  minMinutes: 2,
  maxMinutes: 20,
} as const;

export const VoiceModeSchema = z.enum(VOICE_MODES);

export const VoiceBoardSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("diagram"),
    title: z.string().trim().min(1).max(120),
    nodes: z.array(z.string().trim().min(1).max(40)).min(2).max(6),
    highlightIndex: z.number().int().min(0).max(5).optional(),
    caption: z.string().trim().max(240).optional(),
  }),
  z.object({
    kind: z.literal("code"),
    title: z.string().trim().min(1).max(120),
    lines: z.array(z.string().max(160)).min(1).max(24),
  }),
  z.object({
    kind: z.literal("terminal"),
    title: z.string().trim().min(1).max(120),
    lines: z
      .array(
        z.object({
          prompt: z.boolean().optional(),
          text: z.string().max(160),
        })
      )
      .min(1)
      .max(24),
  }),
  z.object({
    kind: z.literal("notes"),
    title: z.string().trim().min(1).max(120),
    items: z.array(z.string().trim().min(1).max(200)).min(1).max(8),
  }),
]);
export type VoiceBoard = z.infer<typeof VoiceBoardSchema>;

export const VoiceTurnSchema = z.object({
  role: z.enum(["assistant", "user"]),
  content: z.string().min(1),
  at: z.string(),
  inputKind: z.enum(["voice", "text"]).default("voice"),
  board: VoiceBoardSchema.optional(),
});
export type VoiceTurn = z.infer<typeof VoiceTurnSchema>;
export const VoiceTranscriptSchema = z.array(VoiceTurnSchema);

export const StartVoiceSessionSchema = z.object({
  mode: VoiceModeSchema,
  title: z.string().trim().min(1).max(VOICE_LIMITS.titleMax),
  topic: z.string().trim().min(1).max(VOICE_LIMITS.topicMax).optional(),
  opening: z.string().trim().min(1).max(VOICE_LIMITS.openingMax).optional(),
  promptContext: z.string().trim().max(VOICE_LIMITS.promptContextMax).optional(),
  focus: z.array(z.string().trim().min(1).max(60)).max(6).optional(),
  maxTurns: z.number().int().min(VOICE_LIMITS.minTurns).max(VOICE_LIMITS.maxTurns).optional(),
  maxMinutes: z.number().int().min(VOICE_LIMITS.minMinutes).max(VOICE_LIMITS.maxMinutes).optional(),
  courseId: z.string().trim().min(1).max(64).optional(),
  chapterId: z.string().trim().min(1).max(64).optional(),
  blockId: z.string().trim().min(1).max(64).optional(),
  resume: z.boolean().optional(),
});
export type StartVoiceSessionInput = z.infer<typeof StartVoiceSessionSchema>;

export const VoiceTurnInputSchema = z.object({
  text: z.string().trim().min(1, "Say or type a short answer first.").max(VOICE_LIMITS.turnTextMax),
  inputKind: z.enum(["voice", "text"]).default("voice"),
  stream: z.boolean().optional(),
});
export type VoiceTurnInput = z.infer<typeof VoiceTurnInputSchema>;

export const VOICE_TTS_VOICES = [
  "Kore",
  "Puck",
  "Zephyr",
  "Aoede",
  "Charon",
  "Fenrir",
  "Leda",
  "Orus",
] as const;
export type VoiceTtsVoiceName = (typeof VOICE_TTS_VOICES)[number];

export const VOICE_TTS_MODELS = [
  "gemini-3.8-flash-lite-tts",
  "gemini-2.5-flash-preview-tts",
  "gemini-2.5-pro-preview-tts",
] as const;
export type VoiceTtsModelName = (typeof VOICE_TTS_MODELS)[number];

export const VoiceTtsInputSchema = z.object({
  text: z.string().trim().min(1).max(VOICE_LIMITS.ttsTextMax),
  voiceName: z.enum(VOICE_TTS_VOICES).optional(),
  model: z.enum(VOICE_TTS_MODELS).optional(),
});
export type VoiceTtsInput = z.infer<typeof VoiceTtsInputSchema>;

export const VOICE_STT_MIME_TYPES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/wav",
  "audio/mpeg",
] as const;

export const VOICE_LIVE_VOICES = ["Kore", "Puck", "Zephyr", "Aoede"] as const;
export type VoiceLiveVoiceName = (typeof VOICE_LIVE_VOICES)[number];

export const VoiceLiveTokenInputSchema = z.object({
  voiceName: z.enum(VOICE_LIVE_VOICES).optional(),
  resumeHandle: z.string().trim().min(1).max(512).optional(),
});
export type VoiceLiveTokenInput = z.infer<typeof VoiceLiveTokenInputSchema>;

export const VoiceSyncTurnsInputSchema = z.object({
  turns: z.array(VoiceTurnSchema.extend({ content: z.string().min(1).max(VOICE_LIMITS.syncTurnMax) })).min(1).max(10),
  board: VoiceBoardSchema.nullable().optional(),
});
export type VoiceSyncTurnsInput = z.infer<typeof VoiceSyncTurnsInputSchema>;

export const VoiceTranscribeInputSchema = z.object({
  audioBase64: z.string().min(16).max(900_000),
  mimeType: z.enum(VOICE_STT_MIME_TYPES),
  contextHint: z.string().trim().max(400).optional(),
});
export type VoiceTranscribeInput = z.infer<typeof VoiceTranscribeInputSchema>;

export const VoiceImprovementSchema = z.object({
  point: z.string().trim().min(1).max(240),
  fix: z.string().trim().min(1).max(240),
});

export const VoiceFlagSchema = z.object({
  kind: z.string().trim().min(1).max(60),
  quote: z.string().trim().min(1).max(240),
  note: z.string().trim().min(1).max(240),
});

export const VoiceSessionSummarySchema = z.object({
  headline: z.string().trim().min(1).max(200),
  strengths: z.array(z.string().trim().min(1).max(240)).max(5),
  improvements: z.array(VoiceImprovementSchema).max(5),
  nextSteps: z.array(z.string().trim().min(1).max(240)).max(4),
  recallScore: z
    .object({
      recalled: z.number().int().min(0),
      total: z.number().int().min(1),
    })
    .optional(),
  strongConcepts: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
  missedConcepts: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
  decisions: z.array(z.string().trim().min(1).max(200)).max(5).optional(),
  missedRisks: z.array(z.string().trim().min(1).max(200)).max(5).optional(),
  understanding: z.enum(["solid", "partial", "revisit"]).optional(),
  misconceptions: z.array(z.string().trim().min(1).max(200)).max(5).optional(),
  level: z.enum(["beginner", "intermediate", "advanced"]).optional(),
  conceptsCovered: z.array(z.string().trim().min(1).max(160)).max(8).optional(),
  takeaways: z.array(z.string().trim().min(1).max(220)).max(5).optional(),
  flags: z.array(VoiceFlagSchema).max(6).optional(),
});
export type VoiceSessionSummary = z.infer<typeof VoiceSessionSummarySchema>;
