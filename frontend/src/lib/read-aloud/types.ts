export type HighlightTheme = "amber" | "cobalt" | "mint";

export type ReadAloudEngine = "browser" | "cloud";

export type NativeActivityKind = "predict" | "quiz" | "open-question" | "activity" | "diagram" | "code";

export type CodeBlockMode = "pause" | "skip" | "read";

export interface WordSpan {
  index: number;
  text: string;
  start: number;
  end: number;
  domStart?: number;
  domEnd?: number;
}

export interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

export interface NativeActivityAnchor {
  id: string;
  kind: NativeActivityKind;
  label: string;
  promptText: string;
  summary?: string;
  containerEl: Element;
  completed?: boolean;
}

export interface ExtractedSentence {
  index: number;
  text: string;
  /** Optional expanded text spoken aloud (e.g. reading Quiz options aloud while keeping clean highlight text). */
  spokenText?: string;
  words: WordSpan[];
  paragraphIndex: number;
  paragraphText: string;
  sectionHeading?: string;
  blockTag?: string;
  isHeading?: boolean;
  headingLevel?: number;
  activityIntro?: {
    id: string;
    kind: NativeActivityKind;
    label: string;
  };
  nativeActivity?: NativeActivityAnchor;
  nativeActivities?: NativeActivityAnchor[];
  segments: TextSegment[];
  startOffset: number;
  endOffset: number;
}

import type { ChapterCheckpointSuggestedAction, ChapterGuidedAction } from "@/shared/api/chapters";
import type { VoiceTtsModelName, VoiceTtsVoiceName } from "@/shared/voice/schema";

export const READ_ALOUD_SETTINGS_STORAGE_KEY = "edorax:read-aloud:settings";

export const CLOUD_VOICE_OPTIONS: ReadonlyArray<{ id: VoiceTtsVoiceName; label: string }> = [
  { id: "Kore", label: "Kore (Firm & clear)" },
  { id: "Puck", label: "Puck (Upbeat)" },
  { id: "Zephyr", label: "Zephyr (Bright)" },
  { id: "Aoede", label: "Aoede (Warm & calm)" },
  { id: "Charon", label: "Charon (Deep)" },
  { id: "Fenrir", label: "Fenrir (Energetic)" },
  { id: "Leda", label: "Leda (Gentle)" },
  { id: "Orus", label: "Orus (Steady)" },
];

export const CLOUD_TTS_MODEL_OPTIONS: ReadonlyArray<{ id: "" | VoiceTtsModelName; label: string }> = [
  { id: "", label: "Default (Gemini 3.8 Flash Lite TTS)" },
  { id: "gemini-3.8-flash-lite-tts", label: "Gemini 3.8 Flash Lite TTS (Fast)" },
  { id: "gemini-2.5-flash-preview-tts", label: "Gemini 2.5 Flash Preview TTS (Often slow)" },
  { id: "gemini-2.5-pro-preview-tts", label: "Gemini 2.5 Pro Preview TTS (Higher quality, often slow)" },
];

export type GuidedBoundaryMode = "ai" | "section" | "paragraph";
export type GuidedDisplayMode = "modal" | "sidepanel";
export type GuidedActionMode = ChapterGuidedAction;
export type ChapterEndActionMode =
  | "quiz-3"
  | "quiz-5"
  | "summarize"
  | "voice"
  | "live-call"
  | "pause-only"
  | "none";
export type AiCheckpointsStatus = "idle" | "planning" | "ready" | "error";

export interface ReadAloudSettings {
  rate: number;
  engine: ReadAloudEngine;
  browserVoiceUri: string;
  cloudVoiceName: VoiceTtsVoiceName;
  cloudTtsModel: "" | VoiceTtsModelName;
  highlightTheme: HighlightTheme;
  skipCodeBlocks: boolean;
  codeBlockMode: CodeBlockMode;
  pauseOnDiagrams: boolean;
  pauseOnExercises: boolean;
  readInlineQuizChoices: boolean;
  readGoDeeper: boolean;
  guidedMode: boolean;
  guidedBoundary: GuidedBoundaryMode;
  guidedDisplay: GuidedDisplayMode;
  guidedAction: GuidedActionMode;
  chapterEndAction: ChapterEndActionMode;
  voiceSnoozedUntil: number;
  autoSpeakAnswers: boolean;
  autoScroll: boolean;
  clickToRead: boolean;
}

export interface ActivityPauseInfo {
  id?: string;
  label: string;
  kind: NativeActivityKind;
  promptText: string;
  summary?: string;
  feedback?: string;
}

export interface GuidedCheckpointInfo {
  id: string;
  kind: "ai" | "section" | "paragraph" | "chapter-end";
  heading: string;
  excerpt: string;
  nextHeading?: string;
  sentenceIndex: number;
  suggestedAction: ChapterCheckpointSuggestedAction;
  resolvedAction: Exclude<GuidedActionMode, "auto"> | "live-call";
  quizCount?: number;
  hasChapterRecap?: boolean;
  displayMode: GuidedDisplayMode;
}

export interface ReadAloudState {
  status: "idle" | "playing" | "paused";
  sentenceIndex: number;
  totalSentences: number;
  activeSentenceText: string;
  activeSectionHeading: string;
  activeParagraphText: string;
  readingSelection: boolean;
  pausedForActivity: ActivityPauseInfo | null;
  pausedForParagraph: boolean;
  pausedForCheckpoint: GuidedCheckpointInfo | null;
  finishedChapter: boolean;
  aiCheckpointsStatus: AiCheckpointsStatus;
  aiCheckpointsCount: number;
  speakingSnippet: boolean;
  /** The cloud voice was asked for and has not started to sound yet. */
  voiceLoading: boolean;
  error: string | null;
}

export const DEFAULT_READ_ALOUD_SETTINGS: ReadAloudSettings = {
  rate: 1.0,
  engine: "browser",
  browserVoiceUri: "",
  cloudVoiceName: "Kore",
  cloudTtsModel: "",
  highlightTheme: "amber",
  skipCodeBlocks: false,
  codeBlockMode: "pause",
  pauseOnDiagrams: true,
  pauseOnExercises: true,
  readInlineQuizChoices: false,
  readGoDeeper: false,
  guidedMode: false,
  guidedBoundary: "ai",
  guidedDisplay: "sidepanel",
  guidedAction: "auto",
  chapterEndAction: "quiz-3",
  voiceSnoozedUntil: 0,
  autoSpeakAnswers: false,
  autoScroll: true,
  clickToRead: false,
};

export const DEFAULT_READ_ALOUD_SETTINGS_JSON = JSON.stringify(DEFAULT_READ_ALOUD_SETTINGS);

export const INITIAL_READ_ALOUD_STATE: ReadAloudState = {
  status: "idle",
  sentenceIndex: -1,
  totalSentences: 0,
  activeSentenceText: "",
  activeSectionHeading: "",
  activeParagraphText: "",
  readingSelection: false,
  pausedForActivity: null,
  pausedForParagraph: false,
  pausedForCheckpoint: null,
  finishedChapter: false,
  aiCheckpointsStatus: "idle",
  aiCheckpointsCount: 0,
  speakingSnippet: false,
  voiceLoading: false,
  error: null,
};

export const HIGHLIGHT_THEMES: Record<
  HighlightTheme,
  {
    label: string;
    sentenceBg: string;
    wordBg: string;
    wordColor: string;
    darkSentenceBg: string;
    darkWordBg: string;
    darkWordColor: string;
  }
> = {
  amber: {
    label: "Amber",
    sentenceBg: "rgba(255, 201, 51, 0.22)",
    wordBg: "rgba(255, 201, 51, 0.72)",
    wordColor: "#0a0f2c",
    darkSentenceBg: "rgba(255, 201, 51, 0.2)",
    darkWordBg: "rgba(255, 201, 51, 0.64)",
    darkWordColor: "#0a0f2c",
  },
  cobalt: {
    label: "Cobalt",
    sentenceBg: "rgba(36, 52, 224, 0.14)",
    wordBg: "rgba(36, 52, 224, 0.34)",
    wordColor: "#0a0f2c",
    darkSentenceBg: "rgba(122, 139, 255, 0.22)",
    darkWordBg: "rgba(122, 139, 255, 0.56)",
    darkWordColor: "#0a0f2c",
  },
  mint: {
    label: "Mint",
    sentenceBg: "rgba(16, 185, 129, 0.16)",
    wordBg: "rgba(16, 185, 129, 0.45)",
    wordColor: "#062c22",
    darkSentenceBg: "rgba(52, 211, 153, 0.2)",
    darkWordBg: "rgba(52, 211, 153, 0.52)",
    darkWordColor: "#062c22",
  },
};
