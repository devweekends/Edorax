import type { ChapterCheckpointItem } from "@/shared/api/chapters";
import {
  inferSectionSuggestedAction,
  resolveChapterEndAction,
  resolveGuidedAction,
} from "./checkpoints";
import { CloudTtsCache, CloudTtsError, MAX_CACHED_CLIPS } from "./cloud-tts-cache";
import {
  createDomRange,
  createWordRange,
  extractArticleSentences,
  extractRangeSentences,
  findSentenceAtPoint,
} from "./extractor";
import { ChapterHighlighter } from "./highlighter";
import { extractActivityFeedbackText } from "./page-activity";
import { findWordIndexAtCharOffset, chunkLongSentence } from "./segmentation";
import { buildActivityIntroSpeech } from "./teacher-voice-script";
import {
  INITIAL_READ_ALOUD_STATE,
  type AiCheckpointsStatus,
  type ExtractedSentence,
  type GuidedCheckpointInfo,
  type NativeActivityAnchor,
  type ReadAloudSettings,
  type ReadAloudState,
} from "./types";
import { SegmentAnchors } from "./segment-anchors";
import {
  buildPassage,
  estimateSentenceTimings,
  FIRST_PASSAGE_CHARS,
  MAX_PASSAGE_CHARS,
  measureSentenceTimings,
  planPassage,
  type SpeechPassage,
} from "./speech-passages";
import { pickPreferredBrowserVoice } from "./voice-selection";

/**
 * Coordinates chapter extraction, zero-DOM-mutation sentence/word highlights,
 * hybrid browser/cloud speech playback, Smart AI checkpoints, and Edorax activity-card pauses.
 */
/** Learner-facing text for a browser speech error code, with the cloud voice as the way out. */
export function describeSpeechError(code: string | undefined, cloudAvailable: boolean): string {
  const fallback = cloudAvailable ? " Try the cloud voice in Voice settings." : "";
  switch (code) {
    case "not-allowed":
      return `Your browser blocked speech. Press play again to start it.`;
    case "audio-busy":
    case "audio-hardware":
      return `Your device's audio is busy or unavailable. Check your sound output and press play again.`;
    case "network":
      return `The browser voice needs a network connection and couldn't reach it.${fallback}`;
    case "language-unavailable":
    case "voice-unavailable":
      return `This browser has no voice for this text.${fallback}`;
    default:
      return `Your browser couldn't play this voice.${fallback}`;
  }
}

/** Passages fetched ahead of the one being read. */
const PASSAGES_AHEAD = 2;
/** Wait before fetching ahead, so skipping quickly through sentences does not spend the voice allowance. */
const PREFETCH_DELAY_MS = 300;
/** Audio that is already fetched starts sooner than this, so only a real wait shows as loading. */
const VOICE_LOADING_DELAY_MS = 250;

/** How long to read with the browser voice after the cloud voice hits a limit, and what to tell the learner. */
export function cloudVoiceLimitPause(err: unknown): { pauseMs: number; notice: string } | null {
  if (!(err instanceof CloudTtsError)) return null;
  if (err.code === "AI_USER_DAILY_CAP") {
    return {
      pauseMs: Number.POSITIVE_INFINITY,
      notice: "You've used today's cloud voice allowance. Reading continues with your browser voice.",
    };
  }
  if (err.code === "AI_DAILY_CAP") {
    return {
      pauseMs: 10 * 60_000,
      notice: "The cloud voice is busy right now. Reading continues with your browser voice.",
    };
  }
  if (err.code === "TTS_TIMEOUT") {
    return {
      pauseMs: 5 * 60_000,
      notice: "The cloud voice is too slow right now. Reading continues with your browser voice.",
    };
  }
  if (err.status === 429) {
    return {
      pauseMs: 60_000,
      notice: "Cloud voice limit reached for this minute. Reading continues with your browser voice, and the cloud voice returns shortly.",
    };
  }
  return null;
}

export class ChapterSpeechController {
  private articleEl: HTMLElement | null = null;
  private pageSentences: ExtractedSentence[] = [];
  private activeSentences: ExtractedSentence[] = [];
  private aiCheckpoints: ChapterCheckpointItem[] = [];
  private settings: ReadAloudSettings;
  private highlighter: ChapterHighlighter;
  private anchors = new SegmentAnchors();
  private activeWordIndex = -1;
  private onStateChange: (state: ReadAloudState) => void;
  private state: ReadAloudState = { ...INITIAL_READ_ALOUD_STATE };

  private runId = 0;
  private prefetchToken = 0;
  private cloudTtsAvailable = true;
  /** After a cloud voice limit, read with the browser voice until this time. */
  private cloudPausedUntil = 0;
  /** That pause was for a slow voice model, so choosing another model ends it. */
  private cloudPausedForSlowVoice = false;
  private ttsCache = new CloudTtsCache();
  /** Passages already fetched, so a pause or jump inside one continues from the same audio. */
  private recentPassages: SpeechPassage[] = [];
  private prefetchTimer: number | null = null;
  private voiceLoadingTimer: number | null = null;
  private wordTimer: number | null = null;
  private wordFallbackDelayTimer: number | null = null;
  private boundarySupportedVoiceKey: string | null = null;
  private cloudAudio: HTMLAudioElement | null = null;
  private cloudObjectUrl: string | null = null;
  private activityObserver: MutationObserver | null = null;
  private activityContainer: Element | null = null;
  private activityTimer: number | null = null;
  private handledActivityIds = new Set<string>();
  private announcedActivityIntroIds = new Set<string>();
  private activityCueVariantCounter = 0;
  private externalAudioPlayHandler: ((event: Event) => void) | null = null;

  constructor(
    settings: ReadAloudSettings,
    onStateChange: (state: ReadAloudState) => void
  ) {
    this.settings = settings;
    this.onStateChange = onStateChange;
    this.highlighter = new ChapterHighlighter();
    this.highlighter.applyTheme(settings.highlightTheme);

    if (typeof document !== "undefined") {
      this.externalAudioPlayHandler = (event: Event) => {
        const target = event.target;
        if (!(target instanceof HTMLAudioElement)) return;
        if (target === this.cloudAudio) return;
        if (this.state.status !== "idle" || this.state.speakingSnippet) {
          this.stop();
        }
      };
      document.addEventListener("play", this.externalAudioPlayHandler, true);
    }
  }

  public attach(articleEl: HTMLElement | null, scrollEl: HTMLElement | null): void {
    this.articleEl = articleEl;
    this.highlighter.setScrollContainer(scrollEl);
    this.scan();
  }

  public getState(): ReadAloudState {
    return { ...this.state };
  }

  public scan(): ExtractedSentence[] {
    if (!this.articleEl) {
      this.pageSentences = [];
      if (!this.state.readingSelection) {
        this.activeSentences = [];
        this.state.totalSentences = 0;
        this.emit();
      }
      return [];
    }
    this.announcedActivityIntroIds.clear();
    this.pageSentences = extractArticleSentences(this.articleEl, {
      skipCodeBlocks: this.settings.codeBlockMode === "skip",
      codeBlockMode: this.settings.codeBlockMode,
      pauseOnDiagrams: this.settings.pauseOnDiagrams,
      readInlineQuizChoices: this.settings.readInlineQuizChoices,
      readGoDeeper: this.settings.readGoDeeper,
    });
    this.anchors.capture(this.pageSentences);
    if (!this.state.readingSelection) {
      this.activeSentences = this.pageSentences;
      this.state.totalSentences = this.activeSentences.length;
      this.emit();
    }
    return this.pageSentences;
  }

  /**
   * Call after the article's DOM changed while reading. Saving a highlight splits the text nodes the player
   * holds; this finds them again and redraws the current sentence and word, without interrupting the voice.
   */
  public syncAfterDomChange(): void {
    const sentences =
      this.activeSentences === this.pageSentences
        ? this.pageSentences
        : [...this.pageSentences, ...this.activeSentences];
    if (!this.anchors.restore(sentences) || this.state.status === "idle") return;
    const sentence = this.activeSentences[this.state.sentenceIndex];
    if (!sentence) return;
    const doc = this.articleEl?.ownerDocument ?? document;
    this.highlighter.highlightSentenceAndWord(
      this.getActiveSentenceRange(),
      createWordRange(doc, sentence, this.activeWordIndex),
      false
    );
  }

  /** The text of the sentence being read (or paused on), or null when nothing is being read. */
  public getActiveSentenceRange(): Range | null {
    const sentence = this.activeSentences[this.state.sentenceIndex];
    if (!sentence || this.state.status === "idle") return null;
    const doc = this.articleEl?.ownerDocument ?? document;
    return createDomRange(doc, sentence.segments, sentence.startOffset, sentence.endOffset);
  }

  public findSentenceAt(clientX: number, clientY: number): number {
    if (!this.articleEl) return -1;
    if (this.pageSentences.length === 0) this.scan();
    return findSentenceAtPoint(this.articleEl.ownerDocument, this.pageSentences, clientX, clientY);
  }

  public getSentencesSummary(): { index: number; text: string }[] {
    if (this.pageSentences.length === 0) this.scan();
    return this.pageSentences.map((s) => ({ index: s.index, text: s.text }));
  }

  /** Page positions of headings, so guided stops can avoid them. */
  public getHeadingIndexes(): Set<number> {
    return new Set(this.pageSentences.filter((s) => s.isHeading).map((s) => s.index));
  }

  public setAiCheckpoints(items: ChapterCheckpointItem[], status: AiCheckpointsStatus): void {
    this.aiCheckpoints = items;
    this.state.aiCheckpointsStatus = status;
    this.state.aiCheckpointsCount = items.length;
    this.emit();
  }

  public dismissCheckpoint(): void {
    const hadCheckpoint = Boolean(this.state.pausedForCheckpoint || this.state.pausedForParagraph);
    const hadSnippet = this.state.speakingSnippet;
    if (!hadCheckpoint && !hadSnippet) return;
    if (this.state.pausedForCheckpoint?.kind === "chapter-end") {
      // Nothing is left to read, so don't stay paused on the last sentence.
      this.stop();
      return;
    }
    this.state.pausedForCheckpoint = null;
    this.state.pausedForParagraph = false;
    if (hadSnippet) {
      this.runId++;
      this.stopActiveAudio();
      this.state.speakingSnippet = false;
    }
    this.emit();
  }

  public dismissFinishedChapter(): void {
    if (!this.state.finishedChapter) return;
    this.state.finishedChapter = false;
    this.state.sentenceIndex = INITIAL_READ_ALOUD_STATE.sentenceIndex;
    this.emit();
  }

  public setCloudAvailable(available: boolean): void {
    this.cloudTtsAvailable = available;
    if (!available) {
      this.prefetchToken++;
      this.ttsCache.abortPrefetches();
    }
  }

  public updateSettings(next: ReadAloudSettings): void {
    const prevSkip = this.settings.skipCodeBlocks;
    const prevCodeMode = this.settings.codeBlockMode;
    const prevDiagrams = this.settings.pauseOnDiagrams;
    const prevChoices = this.settings.readInlineQuizChoices;
    const prevDeeper = this.settings.readGoDeeper;
    const prevCloudVoice = this.settings.cloudVoiceName;
    const prevCloudModel = this.settings.cloudTtsModel;
    this.settings = next;
    this.highlighter.applyTheme(next.highlightTheme);
    if (
      next.engine !== "cloud" ||
      next.cloudVoiceName !== prevCloudVoice ||
      next.cloudTtsModel !== prevCloudModel
    ) {
      this.prefetchToken++;
      this.ttsCache.abortPrefetches();
    }
    if (next.cloudTtsModel !== prevCloudModel && this.cloudPausedForSlowVoice) {
      this.cloudPausedForSlowVoice = false;
      this.cloudPausedUntil = 0;
    }
    if (this.cloudAudio) {
      this.cloudAudio.playbackRate = clampRate(next.rate);
    }
    if (
      (prevSkip !== next.skipCodeBlocks ||
        prevCodeMode !== next.codeBlockMode ||
        prevDiagrams !== next.pauseOnDiagrams ||
        prevChoices !== next.readInlineQuizChoices ||
        prevDeeper !== next.readGoDeeper) &&
      this.state.status === "idle"
    ) {
      this.scan();
    }
  }

  public clearError(): void {
    if (this.state.error) {
      this.state.error = null;
      this.emit();
    }
  }

  public play(startIndex?: number): void {
    this.pauseExternalAudios();
    this.clearActivityObserver();
    this.highlighter.resumeAutoScroll();

    if (this.state.status === "paused" && startIndex === undefined && !this.state.readingSelection) {
      this.resume();
      return;
    }

    const sentences = this.scan();
    if (sentences.length === 0) {
      this.state.error = "No readable text found in this chapter.";
      this.emit();
      return;
    }

    this.activeSentences = sentences;
    const idx =
      typeof startIndex === "number" && startIndex >= 0 && startIndex < sentences.length
        ? startIndex
        : !this.state.finishedChapter &&
            this.state.sentenceIndex >= 0 &&
            this.state.sentenceIndex < sentences.length
          ? this.state.sentenceIndex
          : 0;

    this.state = {
      ...this.state,
      status: "playing",
      readingSelection: false,
      totalSentences: sentences.length,
      pausedForActivity: null,
      pausedForParagraph: false,
      pausedForCheckpoint: null,
      finishedChapter: false,
      speakingSnippet: false,
      error: null,
    };
    this.speakIndex(idx);
  }

  public playRange(range: Range): void {
    this.pauseExternalAudios();
    this.clearActivityObserver();
    this.highlighter.resumeAutoScroll();
    const doc = this.articleEl?.ownerDocument ?? range.startContainer.ownerDocument ?? document;
    const selected = extractRangeSentences(doc, range);
    if (selected.length === 0) {
      this.state.error = "Select readable text inside the chapter to listen.";
      this.emit();
      return;
    }

    this.anchors.capture(selected);
    this.activeSentences = selected;
    this.state = {
      ...this.state,
      status: "playing",
      readingSelection: true,
      totalSentences: selected.length,
      pausedForActivity: null,
      pausedForParagraph: false,
      pausedForCheckpoint: null,
      finishedChapter: false,
      speakingSnippet: false,
      error: null,
    };
    this.speakIndex(0);
  }

  public speakSnippet(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    const run = ++this.runId;
    this.stopActiveAudio();
    this.pauseExternalAudios();
    this.state = {
      ...this.state,
      status: this.state.status === "playing" ? "paused" : this.state.status,
      speakingSnippet: true,
      error: null,
    };
    this.emit();

    this.speakPlainText(clean, run, {
      onComplete: () => {
        if (this.runId !== run) return;
        this.state.speakingSnippet = false;
        this.emit();
      },
      onFail: (msg) => {
        if (this.runId !== run) return;
        this.state.speakingSnippet = false;
        this.state.error = msg;
        this.emit();
      },
    });
  }

  public stopSnippet(): void {
    if (!this.state.speakingSnippet) return;
    this.runId++;
    this.stopActiveAudio();
    this.state.speakingSnippet = false;
    this.emit();
  }

  public pause(): void {
    if (this.state.status !== "playing") {
      if (this.state.speakingSnippet) {
        this.stopSnippet();
      }
      return;
    }
    this.runId++;
    this.stopActiveAudio();
    this.state.status = "paused";
    this.emit();
  }

  public resume(): void {
    if (this.state.status !== "paused") return;
    this.pauseExternalAudios();
    const wasActivityPause = Boolean(this.state.pausedForActivity);
    const currentSentence = this.activeSentences[this.state.sentenceIndex];
    const nextPendingActivity = wasActivityPause
      ? this.findNextPendingActivity(currentSentence)
      : undefined;

    if (nextPendingActivity) {
      this.handledActivityIds.add(nextPendingActivity.id);
      this.state.pausedForParagraph = false;
      this.state.pausedForCheckpoint = null;
      this.state.speakingSnippet = false;
      this.pauseForNativeActivity(nextPendingActivity);
      return;
    }

    const currentIdx = this.state.sentenceIndex;
    const nextIdx =
      wasActivityPause || this.state.pausedForParagraph || this.state.pausedForCheckpoint
        ? this.state.sentenceIndex + 1
        : Math.max(0, this.state.sentenceIndex);

    this.clearActivityObserver();
    this.state.pausedForActivity = null;
    this.state.pausedForParagraph = false;
    this.state.pausedForCheckpoint = null;
    this.state.speakingSnippet = false;

    if (nextIdx >= this.activeSentences.length) {
      if (wasActivityPause) this.endReading(currentIdx);
      else this.stop();
      return;
    }
    this.state.status = "playing";
    this.highlighter.resumeAutoScroll();
    this.speakIndex(nextIdx);
  }

  public speakFeedbackAndContinue(): void {
    const feedback = this.state.pausedForActivity?.feedback;
    if (!feedback) {
      this.resume();
      return;
    }
    this.pauseExternalAudios();
    this.clearActivityObserver();
    const run = ++this.runId;
    this.state.pausedForActivity = null;
    this.state.status = "playing";
    this.emit();

    const advanceOrPauseNextActivity = () => {
      const nextPending = this.findNextPendingActivity(this.activeSentences[this.state.sentenceIndex]);
      if (nextPending) {
        this.handledActivityIds.add(nextPending.id);
        this.pauseForNativeActivity(nextPending);
        return;
      }
      const nextIdx = this.state.sentenceIndex + 1;
      if (nextIdx >= this.activeSentences.length) {
        this.endReading(this.state.sentenceIndex);
        return;
      }
      this.speakIndex(nextIdx);
    };

    this.speakPlainText(feedback, run, {
      onComplete: () => {
        if (this.runId !== run) return;
        advanceOrPauseNextActivity();
      },
      onFail: (msg) => {
        if (this.runId !== run) return;
        this.state.error = msg;
        advanceOrPauseNextActivity();
      },
    });
  }

  public stop(): void {
    this.runId++;
    this.stopActiveAudio();
    this.clearActivityObserver();
    this.highlighter.clear();
    this.announcedActivityIntroIds.clear();
    this.handledActivityIds.clear();
    this.activityCueVariantCounter = 0;
    this.activeSentences = this.pageSentences;
    this.state = {
      ...INITIAL_READ_ALOUD_STATE,
      totalSentences: this.pageSentences.length,
      aiCheckpointsStatus: this.aiCheckpoints.length > 0 ? "ready" : this.state.aiCheckpointsStatus,
      aiCheckpointsCount: this.aiCheckpoints.length,
    };
    this.emit();
  }

  public next(): void {
    if (this.activeSentences.length === 0) return;
    const nextIdx = Math.min(this.activeSentences.length - 1, Math.max(0, this.state.sentenceIndex + 1));
    this.jumpTo(nextIdx);
  }

  public prev(): void {
    if (this.activeSentences.length === 0) return;
    const prevIdx = Math.max(0, this.state.sentenceIndex - 1);
    this.jumpTo(prevIdx);
  }

  public jumpTo(index: number): void {
    if (this.activeSentences.length === 0) {
      this.scan();
    }
    if (index < 0 || index >= this.activeSentences.length) return;
    this.pauseExternalAudios();
    this.clearActivityObserver();
    this.highlighter.resumeAutoScroll();
    this.state.pausedForActivity = null;
    this.state.pausedForParagraph = false;
    this.state.pausedForCheckpoint = null;
    this.state.finishedChapter = false;
    this.state.speakingSnippet = false;
    this.state.status = "playing";
    this.state.error = null;
    this.speakIndex(index);
  }

  /** Scrolls smoothly to the matching heading (h1-h3) inside the article element. */
  public scrollToHeading(headingText: string): boolean {
    return scrollArticleToHeading(this.articleEl, headingText);
  }

  public destroy(): void {
    this.stop();
    this.ttsCache.clear();
    this.highlighter.destroy();
    if (this.externalAudioPlayHandler && typeof document !== "undefined") {
      document.removeEventListener("play", this.externalAudioPlayHandler, true);
      this.externalAudioPlayHandler = null;
    }
  }

  private speakIndex(index: number): void {
    const sentence = this.activeSentences[index];
    if (!sentence) {
      this.stop();
      return;
    }

    const run = ++this.runId;
    const intro = sentence.activityIntro;
    const shouldSpeakIntro =
      Boolean(intro) &&
      !this.announcedActivityIntroIds.has(intro!.id) &&
      this.settings.autoSpeakAnswers &&
      (this.settings.guidedMode || this.settings.pauseOnExercises);
    const passage = this.useCloudVoice() ? this.choosePassage(index) : null;
    const introText =
      shouldSpeakIntro && intro
        ? buildActivityIntroSpeech(intro.label, intro.kind, this.activityCueVariantCounter++)
        : "";
    if (shouldSpeakIntro && intro && introText) {
      this.announcedActivityIntroIds.add(intro.id);
    }

    const keepTexts = [
      introText,
      ...(passage ? [passage, ...this.upcomingPassages(passage)].map((item) => item.text) : []),
    ].filter(Boolean);
    this.stopActiveAudio({ abortTts: "except-text", keepTexts });

    this.showSentence(index);

    const finishSentence = () => {
      if (this.runId !== run) return;
      if (this.pauseAfterSentence(index)) return;

      const nextIdx = index + 1;
      if (!this.activeSentences[nextIdx]) {
        this.endReading(index);
        return;
      }

      this.speakIndex(nextIdx);
    };

    const onWordIndex = (wordIdx: number) => {
      if (this.runId !== run) return;
      this.showWord(sentence, wordIdx);
    };

    const startSentenceSpeech = () => {
      if (this.runId !== run) return;
      if (passage && this.useCloudVoice()) {
        this.scheduleCloudPrefetch(passage, run);
        void this.speakPassage(passage, index, run, (notice) => {
          if (this.runId !== run) return;
          this.state.error = notice;
          this.emit();
          this.speakBrowserSentence(sentence, run, onWordIndex, finishSentence);
        });
        return;
      }

      this.speakBrowserSentence(sentence, run, onWordIndex, finishSentence);
    };

    if (introText) {
      this.speakPlainText(introText, run, {
        onComplete: startSentenceSpeech,
        onFail: startSentenceSpeech,
      });
      return;
    }

    startSentenceSpeech();
  }

  /** Marks a sentence as the one being read, on the page and in the player. */
  private showSentence(index: number): void {
    const sentence = this.activeSentences[index];
    if (!sentence) return;
    const doc = this.articleEl?.ownerDocument ?? document;
    const sentenceRange = createDomRange(doc, sentence.segments, sentence.startOffset, sentence.endOffset);
    this.activeWordIndex = -1;
    this.highlighter.highlightSentenceAndWord(sentenceRange, null, this.settings.autoScroll);
    this.state = {
      ...this.state,
      sentenceIndex: index,
      totalSentences: this.activeSentences.length,
      activeSentenceText: sentence.text,
      activeSectionHeading: sentence.sectionHeading ?? "",
      activeParagraphText: sentence.paragraphText,
    };
    this.emit();
  }

  private showWord(sentence: ExtractedSentence, wordIdx: number): void {
    this.activeWordIndex = wordIdx;
    const doc = this.articleEl?.ownerDocument ?? document;
    this.highlighter.highlightWordOnly(createWordRange(doc, sentence, wordIdx), this.settings.autoScroll);
  }

  /** Pauses for an activity or a guided stop that belongs after this sentence. Returns whether it did. */
  private pauseAfterSentence(index: number): boolean {
    const activity = this.findNextPendingActivity(this.activeSentences[index]);
    if (activity) {
      this.handledActivityIds.add(activity.id);
      this.pauseForNativeActivity(activity);
      return true;
    }
    const checkpoint = this.resolveCheckpointAt(index);
    if (!checkpoint) return false;
    this.state.status = "paused";
    this.state.pausedForParagraph = checkpoint.kind === "paragraph";
    this.state.pausedForCheckpoint = {
      id: `ckpt-${checkpoint.kind}-${index}-${Date.now()}`,
      ...checkpoint,
    };
    this.emit();
    return true;
  }

  /** Reading may stop after this sentence, or something else is said before the next one. */
  private passageBreaksAfter(index: number): boolean {
    if (this.isGuidedPauseAtSentence(index) || this.resolveCheckpointAt(index)) return true;
    const intro = this.activeSentences[index + 1]?.activityIntro;
    return (
      Boolean(intro) &&
      !this.announcedActivityIntroIds.has(intro!.id) &&
      this.settings.autoSpeakAnswers &&
      (this.settings.guidedMode || this.settings.pauseOnExercises)
    );
  }

  private planPassageFrom(index: number, maxChars: number): SpeechPassage | null {
    return planPassage(this.activeSentences, index, maxChars, (i) => this.passageBreaksAfter(i));
  }

  private hasAudio(text: string): boolean {
    return this.ttsCache.has(text, this.settings.cloudVoiceName, this.settings.cloudTtsModel || undefined);
  }

  /** Fetched passages that still match the page, newest first. */
  private findFetched(matches: (passage: SpeechPassage) => boolean): SpeechPassage | undefined {
    return this.recentPassages.find(
      (item) =>
        matches(item) &&
        item.end < this.activeSentences.length &&
        buildPassage(this.activeSentences, item.start, item.end).text === item.text &&
        this.hasAudio(item.text)
    );
  }

  private rememberPassage(passage: SpeechPassage): void {
    this.recentPassages = [passage, ...this.recentPassages.filter((item) => item.text !== passage.text)].slice(
      0,
      MAX_CACHED_CLIPS
    );
  }

  /** The passage to read from this sentence, preferring audio that is already here or on its way. */
  private choosePassage(index: number): SpeechPassage | null {
    return (
      this.findFetched((item) => item.start === index) ??
      this.findFetched((item) => item.start < index && index <= item.end) ??
      this.planPassageFrom(index, FIRST_PASSAGE_CHARS)
    );
  }

  /** The next passages to fetch, stopping where reading will pause. */
  private upcomingPassages(passage: SpeechPassage): SpeechPassage[] {
    const upcoming: SpeechPassage[] = [];
    let last = passage;
    const pausesWithin = ({ start, end }: SpeechPassage) => {
      for (let i = start; i <= end; i++) if (this.isGuidedPauseAtSentence(i)) return true;
      return false;
    };
    while (upcoming.length < PASSAGES_AHEAD && !pausesWithin(last)) {
      const from = last.end + 1;
      // Guided stops can arrive after audio was fetched. Keep that audio: reading can stop partway through it.
      const next =
        this.findFetched((item) => item.start === from) ?? this.planPassageFrom(from, MAX_PASSAGE_CHARS);
      if (!next) break;
      upcoming.push(next);
      last = next;
    }
    return upcoming;
  }

  /** Plays a passage from one of its sentences, moving the marking along as each sentence is spoken. */
  private async speakPassage(
    passage: SpeechPassage,
    fromIndex: number,
    run: number,
    onFallback: (notice: string) => void
  ): Promise<void> {
    this.rememberPassage(passage);
    const { cloudVoiceName, cloudTtsModel } = this.settings;
    let timings = estimateSentenceTimings(passage.weights);
    let current = fromIndex;
    let maxWordIdx = -1;

    await this.speakCloud(passage.text, run, {
      onAudio: async (blob) => {
        if (passage.weights.length > 1) timings = measureSentenceTimings(passage.weights, await blob.arrayBuffer());
        return timings[fromIndex - passage.start]?.start ?? 0;
      },
      onProgress: (ratio) => {
        while (current < passage.end && ratio >= timings[current + 1 - passage.start]!.start) {
          if (this.pauseAfterSentence(current)) {
            // A stop planned after this audio was made. Reading continues from the same clip.
            this.runId++;
            this.releaseCloudAudio();
            return;
          }
          current += 1;
          maxWordIdx = -1;
          if (
            this.settings.engine !== "cloud" ||
            this.settings.cloudVoiceName !== cloudVoiceName ||
            this.settings.cloudTtsModel !== cloudTtsModel
          ) {
            this.speakIndex(current);
            return;
          }
          this.showSentence(current);
        }
        const sentence = this.activeSentences[current];
        const timing = timings[current - passage.start];
        if (!sentence || !timing) return;
        const spoken = Math.min(1, Math.max(0, (ratio - timing.start) / Math.max(0.001, timing.end - timing.start)));
        const wordIdx = findWordIndexAtCharOffset(sentence.words, Math.floor(spoken * (sentence.text.length - 1)));
        if (wordIdx >= 0 && wordIdx >= maxWordIdx) {
          maxWordIdx = wordIdx;
          this.showWord(sentence, wordIdx);
        }
      },
      onComplete: () => {
        if (this.runId !== run) return;
        // A slow timer can miss the last short sentences of a clip that has already ended.
        for (; current < passage.end; current += 1) {
          if (this.pauseAfterSentence(current)) return;
          this.showSentence(current + 1);
        }
        if (this.pauseAfterSentence(passage.end)) return;
        if (this.activeSentences[passage.end + 1]) this.speakIndex(passage.end + 1);
        else this.endReading(passage.end);
      },
      onFallback: (notice) => {
        // The clip broke partway: carry on from the sentence it had reached.
        if (this.runId === run && current !== fromIndex) this.speakIndex(current);
        else onFallback(notice);
      },
    });
  }

  private speakBrowserSentence(
    sentence: ExtractedSentence,
    run: number,
    onWordIndex: (wordIdx: number) => void,
    onComplete: () => void
  ): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      this.state.status = "paused";
      this.state.error = "Browser speech synthesis is unavailable here.";
      this.emit();
      return;
    }

    const speechText = sentence.spokenText ?? sentence.text;
    const chunks = chunkLongSentence(speechText, 220);
    let maxWordIdx = -1;
    const speakChunk = (chunkIdx: number) => {
      if (this.runId !== run) return;
      const chunk = chunks[chunkIdx];
      if (!chunk) {
        onComplete();
        return;
      }

      this.clearWordTimer();
      const utterance = new SpeechSynthesisUtterance(chunk.text);
      utterance.rate = clampRate(this.settings.rate);
      utterance.pitch = 1.0;

      const voice = pickPreferredBrowserVoice(
        window.speechSynthesis.getVoices(),
        this.settings.browserVoiceUri
      );
      if (voice) utterance.voice = voice;
      const voiceKey = voice ? voice.voiceURI || voice.name || "default" : "default";

      let gotBoundary = false;
      utterance.onboundary = (event) => {
        if (this.runId !== run) return;
        if (event.name && event.name !== "word") return;
        gotBoundary = true;
        this.boundarySupportedVoiceKey = voiceKey;
        this.clearWordTimer();
        const clampedOffset = Math.min(sentence.text.length, chunk.startOffset + event.charIndex);
        const wordIdx = findWordIndexAtCharOffset(sentence.words, clampedOffset);
        if (wordIdx >= 0 && wordIdx >= maxWordIdx) {
          maxWordIdx = wordIdx;
          onWordIndex(wordIdx);
        }
      };

      // Defer fallback word pulse until audio actually begins and give native boundary events a short grace window.
      utterance.onstart = () => {
        if (this.runId !== run || gotBoundary) return;
        const startedAt = Date.now();
        const graceMs = this.boundarySupportedVoiceKey === voiceKey ? 900 : 450;
        this.wordFallbackDelayTimer = window.setTimeout(() => {
          this.wordFallbackDelayTimer = null;
          if (this.runId !== run || gotBoundary) return;
          const chunkWords = chunk.text.split(/\s+/).filter(Boolean).length;
          const approxMs = Math.max(400, (chunkWords / Math.max(0.6, this.settings.rate * 2.7)) * 1000);
          this.wordTimer = window.setInterval(() => {
            if (this.runId !== run || gotBoundary) {
              this.clearWordTimer();
              return;
            }
            const ratio = Math.min(0.98, (Date.now() - startedAt) / approxMs);
            const charApprox = Math.min(
              sentence.text.length,
              chunk.startOffset + Math.floor(ratio * chunk.text.length)
            );
            const wordIdx = findWordIndexAtCharOffset(sentence.words, charApprox);
            if (wordIdx >= 0 && wordIdx >= maxWordIdx) {
              maxWordIdx = wordIdx;
              onWordIndex(wordIdx);
            }
          }, 120);
        }, graceMs);
      };

      utterance.onend = () => {
        if (this.runId !== run) return;
        this.clearWordTimer();
        speakChunk(chunkIdx + 1);
      };

      utterance.onerror = (event) => {
        if (this.runId !== run) return;
        this.clearWordTimer();
        if (event.error === "interrupted" || event.error === "canceled") return;
        this.state.status = "paused";
        this.state.error = describeSpeechError(event.error, this.cloudTtsAvailable);
        this.emit();
      };

      window.speechSynthesis.speak(utterance);
    };

    speakChunk(0);
  }

  private speakPlainText(
    text: string,
    run: number,
    callbacks: { onComplete: () => void; onFail: (msg: string) => void }
  ): void {
    if (this.useCloudVoice()) {
      void this.speakCloud(text, run, {
        onComplete: callbacks.onComplete,
        onFallback: () => {
          if (this.runId !== run) return;
          this.speakPlainBrowser(text, run, callbacks);
        },
      });
      return;
    }
    this.speakPlainBrowser(text, run, callbacks);
  }

  private speakPlainBrowser(
    text: string,
    run: number,
    callbacks: { onComplete: () => void; onFail: (msg: string) => void }
  ): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      callbacks.onFail("Browser speech synthesis is unavailable here.");
      return;
    }

    const chunks = chunkLongSentence(text, 220);
    const speakChunk = (chunkIdx: number) => {
      if (this.runId !== run) return;
      const chunk = chunks[chunkIdx];
      if (!chunk) {
        callbacks.onComplete();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunk.text);
      utterance.rate = clampRate(this.settings.rate);
      utterance.pitch = 1.0;
      const voice = pickPreferredBrowserVoice(
        window.speechSynthesis.getVoices(),
        this.settings.browserVoiceUri
      );
      if (voice) utterance.voice = voice;
      utterance.onend = () => {
        if (this.runId !== run) return;
        speakChunk(chunkIdx + 1);
      };
      utterance.onerror = (event) => {
        if (this.runId !== run) return;
        if (event.error === "interrupted" || event.error === "canceled") return;
        callbacks.onFail(describeSpeechError(event.error, this.cloudTtsAvailable));
      };
      window.speechSynthesis.speak(utterance);
    };

    speakChunk(0);
  }

  private useCloudVoice(): boolean {
    return this.settings.engine === "cloud" && this.cloudTtsAvailable && Date.now() >= this.cloudPausedUntil;
  }

  private async speakCloud(
    text: string,
    run: number,
    options: {
      /** Called with the clip before it plays. Returns where to start, as a fraction of its length. */
      onAudio?: (blob: Blob) => Promise<number>;
      onProgress?: (ratio: number) => void;
      onComplete: () => void;
      onFallback: (notice: string) => void;
    }
  ): Promise<void> {
    this.clearVoiceLoading();
    this.voiceLoadingTimer = window.setTimeout(() => {
      this.voiceLoadingTimer = null;
      if (this.runId !== run) return;
      this.state.voiceLoading = true;
      this.emit();
    }, VOICE_LOADING_DELAY_MS);
    try {
      const blob = await this.ttsCache.fetchForeground(
        text,
        this.settings.cloudVoiceName,
        this.settings.cloudTtsModel || undefined
      );
      const startAt = (await options.onAudio?.(blob)) ?? 0;
      if (this.runId !== run) return;

      const url = URL.createObjectURL(blob);
      this.cloudObjectUrl = url;
      const audio = new Audio(url);
      audio.playbackRate = clampRate(this.settings.rate);
      (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
      this.cloudAudio = audio;

      audio.onended = () => {
        if (this.runId !== run) return;
        this.clearWordTimer();
        options.onComplete();
      };
      audio.onerror = () => {
        if (this.runId !== run) return;
        this.clearWordTimer();
        options.onFallback("Could not play cloud audio — using browser voice.");
      };

      if (startAt > 0) {
        await new Promise<void>((resolve) => {
          audio.onloadedmetadata = () => resolve();
          if (audio.readyState >= 1) resolve();
          window.setTimeout(resolve, 1000);
        });
        if (this.runId !== run) return;
        if (Number.isFinite(audio.duration)) audio.currentTime = startAt * audio.duration;
      }
      await audio.play();
      if (this.runId !== run) return;
      if (this.clearVoiceLoading()) this.emit();
      this.wordTimer = window.setInterval(() => {
        if (
          this.runId !== run ||
          audio.paused ||
          audio.currentTime <= 0 ||
          !audio.duration ||
          !Number.isFinite(audio.duration)
        ) {
          return;
        }
        options.onProgress?.(Math.min(0.99, Math.max(0, audio.currentTime / audio.duration)));
      }, 90);
    } catch (err) {
      if (this.runId !== run) return;
      if (this.clearVoiceLoading()) this.emit();
      if (err instanceof CloudTtsError && err.permanent) {
        this.setCloudAvailable(false);
      }
      const limit = cloudVoiceLimitPause(err);
      if (limit) {
        this.cloudPausedUntil = Date.now() + limit.pauseMs;
        this.cloudPausedForSlowVoice = err instanceof CloudTtsError && err.code === "TTS_TIMEOUT";
        options.onFallback(limit.notice);
        return;
      }
      const message =
        err instanceof Error && err.message ? err.message : "Cloud voice unavailable — using browser voice.";
      options.onFallback(message);
    }
  }

  private getSentenceActivities(sentence: ExtractedSentence | undefined): NativeActivityAnchor[] {
    if (!sentence) return [];
    if (sentence.nativeActivities && sentence.nativeActivities.length > 0) {
      return sentence.nativeActivities;
    }
    return sentence.nativeActivity ? [sentence.nativeActivity] : [];
  }

  private findNextPendingActivity(sentence: ExtractedSentence | undefined): NativeActivityAnchor | undefined {
    return this.getSentenceActivities(sentence).find((activity) => this.shouldPauseForActivity(activity));
  }

  private shouldPauseForActivity(activity: NativeActivityAnchor | undefined): boolean {
    if (!activity || activity.completed || this.handledActivityIds.has(activity.id)) {
      return false;
    }
    if (activity.kind === "diagram") {
      return this.settings.pauseOnDiagrams;
    }
    if (activity.kind === "code") {
      return this.settings.codeBlockMode === "pause";
    }
    return this.settings.guidedMode || this.settings.pauseOnExercises;
  }

  private isGuidedPauseAtSentence(index: number): boolean {
    const sentence = this.activeSentences[index];
    if (this.findNextPendingActivity(sentence)) {
      return true;
    }
    if (!this.settings.guidedMode) return false;
    if (
      !this.state.readingSelection &&
      this.settings.guidedBoundary === "ai" &&
      this.aiCheckpoints.some((cp) => cp.stopAfterSentenceIndex === index)
    ) {
      return true;
    }
    return false;
  }

  /** Fetches the next passages while this one loads and plays, so there is no gap between them. */
  private scheduleCloudPrefetch(passage: SpeechPassage, run: number): void {
    const token = ++this.prefetchToken;
    this.clearPrefetchTimer();
    this.prefetchTimer = window.setTimeout(() => {
      this.prefetchTimer = null;
      if (this.runId !== run || this.prefetchToken !== token || !this.useCloudVoice()) return;
      for (const upcoming of this.upcomingPassages(passage)) {
        this.rememberPassage(upcoming);
        void this.ttsCache.prefetch(
          upcoming.text,
          this.settings.cloudVoiceName,
          this.settings.cloudTtsModel || undefined
        );
      }
    }, PREFETCH_DELAY_MS);
  }

  private clearPrefetchTimer(): void {
    if (this.prefetchTimer === null) return;
    window.clearTimeout(this.prefetchTimer);
    this.prefetchTimer = null;
  }

  /**
   * Returns the checkpoint about to fire at `index`, or at `index + 1` when `index` is
   * a very short lead-in sentence before the pause boundary.
   */
  public getImminentCheckpoint(index: number): Omit<GuidedCheckpointInfo, "id"> | null {
    const immediate = this.resolveCheckpointAt(index);
    if (immediate) return immediate;

    const current = this.activeSentences[index];
    const next = this.activeSentences[index + 1];
    if (
      current &&
      next &&
      next.text.length < 70 &&
      !this.findNextPendingActivity(current)
    ) {
      return this.resolveCheckpointAt(index + 1);
    }
    return null;
  }

  private resolveCheckpointAt(index: number): Omit<GuidedCheckpointInfo, "id"> | null {
    if (!this.settings.guidedMode || this.state.readingSelection) return null;
    const sentence = this.activeSentences[index];
    if (!sentence) return null;
    if (this.findNextPendingActivity(sentence)) {
      return null;
    }

    const nextSentence = this.activeSentences[index + 1];
    if (!nextSentence) {
      const endSpec = resolveChapterEndAction(
        this.settings.chapterEndAction,
        this.settings.voiceSnoozedUntil
      );
      if (!endSpec) return null;
      const heading =
        this.articleEl?.ownerDocument?.querySelector("h1")?.textContent?.trim() ||
        sentence.sectionHeading ||
        "This chapter";
      const hasChapterRecap = Boolean(this.articleEl?.querySelector("[data-chapter-recap]"));
      return {
        kind: "chapter-end",
        heading,
        excerpt: this.collectIndexRangeExcerpt(Math.max(0, index - 5), index),
        sentenceIndex: index,
        suggestedAction: endSpec.resolvedAction === "summarize" ? "summarize" : "quiz",
        resolvedAction: endSpec.resolvedAction,
        ...(endSpec.quizCount ? { quizCount: endSpec.quizCount } : {}),
        ...(hasChapterRecap ? { hasChapterRecap: true } : {}),
        displayMode: this.settings.guidedDisplay,
      };
    }

    if (this.settings.guidedBoundary === "ai" && this.aiCheckpoints.length > 0) {
      const matched = this.aiCheckpoints.find((cp) => cp.stopAfterSentenceIndex === index);
      if (!matched) return null;
      return {
        kind: "ai",
        heading: matched.topic,
        excerpt: this.collectIndexRangeExcerpt(
          matched.startSentenceIndex,
          matched.stopAfterSentenceIndex
        ),
        sentenceIndex: index,
        suggestedAction: matched.suggestedAction,
        resolvedAction: resolveGuidedAction(
          this.settings.guidedAction,
          matched.suggestedAction,
          this.settings.voiceSnoozedUntil
        ),
        displayMode: this.settings.guidedDisplay,
      };
    }

    if (this.settings.guidedBoundary === "section" || this.settings.guidedBoundary === "ai") {
      const nextIsSectionHeading = Boolean(
        nextSentence.isHeading && (nextSentence.headingLevel ?? 9) <= 3
      );
      const hasSectionBody = !sentence.isHeading || (sentence.headingLevel ?? 9) > 3;
      if (!nextIsSectionHeading || !hasSectionBody) return null;
      const heading = sentence.sectionHeading || "This section";
      const { excerpt, sentenceCount } = this.collectSectionExcerpt(index, heading);
      const suggestedAction = inferSectionSuggestedAction(sentenceCount, excerpt);
      return {
        kind: "section",
        heading,
        excerpt,
        nextHeading: nextSentence.text,
        sentenceIndex: index,
        suggestedAction,
        resolvedAction: resolveGuidedAction(
          this.settings.guidedAction,
          suggestedAction,
          this.settings.voiceSnoozedUntil
        ),
        displayMode: this.settings.guidedDisplay,
      };
    }

    if (
      nextSentence.paragraphIndex !== sentence.paragraphIndex &&
      !(sentence.isHeading && (sentence.headingLevel ?? 9) <= 3)
    ) {
      const excerpt = sentence.paragraphText.slice(0, 1000);
      const suggestedAction = inferSectionSuggestedAction(1, excerpt);
      return {
        kind: "paragraph",
        heading: sentence.sectionHeading || "Paragraph",
        excerpt,
        sentenceIndex: index,
        suggestedAction,
        resolvedAction: resolveGuidedAction(
          this.settings.guidedAction,
          suggestedAction,
          this.settings.voiceSnoozedUntil
        ),
        displayMode: this.settings.guidedDisplay,
      };
    }

    return null;
  }

  private collectIndexRangeExcerpt(startIdx: number, endIdx: number): string {
    const parts: string[] = [];
    for (let i = Math.max(0, startIdx); i <= Math.min(this.activeSentences.length - 1, endIdx); i++) {
      const s = this.activeSentences[i];
      if (s) parts.push(s.text);
    }
    return parts.join(" ").slice(0, 1000);
  }

  private collectSectionExcerpt(endIndex: number, heading: string): { excerpt: string; sentenceCount: number } {
    const parts: string[] = [];
    let len = 0;
    for (let i = endIndex; i >= 0 && len < 1000; i--) {
      const s = this.activeSentences[i];
      if (!s) break;
      if ((s.sectionHeading || "This section") !== heading) break;
      parts.unshift(s.text);
      len += s.text.length + 1;
    }
    return { excerpt: parts.join(" ").slice(0, 1000), sentenceCount: parts.length };
  }

  private pauseForNativeActivity(activity: NativeActivityAnchor): void {
    this.clearActivityObserver();
    this.activityContainer = activity.containerEl;
    if (
      this.settings.autoScroll &&
      typeof (activity.containerEl as { scrollIntoView?: unknown }).scrollIntoView === "function"
    ) {
      (activity.containerEl as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
    }
    const isInteractiveExercise = activity.kind !== "diagram" && activity.kind !== "code";
    const initialFeedback = isInteractiveExercise ? extractActivityFeedbackText(activity.containerEl) : "";

    this.state.status = "paused";
    this.state.pausedForActivity = {
      id: activity.id,
      label: activity.label,
      kind: activity.kind,
      promptText: activity.promptText,
      ...(activity.summary ? { summary: activity.summary } : {}),
      ...(initialFeedback ? { feedback: initialFeedback } : {}),
    };
    this.emit();

    if (!isInteractiveExercise || typeof MutationObserver === "undefined") return;
    this.activityObserver = new MutationObserver(() => {
      if (this.activityTimer !== null) window.clearTimeout(this.activityTimer);
      this.activityTimer = window.setTimeout(() => {
        if (!this.activityContainer || !this.state.pausedForActivity) return;
        const nextFeedback = extractActivityFeedbackText(this.activityContainer);
        if (nextFeedback && nextFeedback !== this.state.pausedForActivity.feedback) {
          this.state.pausedForActivity = {
            ...this.state.pausedForActivity,
            feedback: nextFeedback,
          };
          this.emit();
        }
      }, 200);
    });
    this.activityObserver.observe(activity.containerEl, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  private clearActivityObserver(): void {
    if (this.activityTimer !== null) {
      window.clearTimeout(this.activityTimer);
      this.activityTimer = null;
    }
    this.activityObserver?.disconnect();
    this.activityObserver = null;
    this.activityContainer = null;
  }

  /** The last sentence is done: offer the chapter-end check-in if one is due, then finish. */
  private endReading(lastIndex: number): void {
    if (this.state.readingSelection) this.stop();
    else if (!this.pauseAfterSentence(lastIndex)) this.finishNaturalChapterPlayback();
  }

  private finishNaturalChapterPlayback(): void {
    this.runId++;
    this.stopActiveAudio();
    this.handledActivityIds.clear();
    this.clearActivityObserver();
    this.highlighter.clear();
    this.activeSentences = this.pageSentences;
    this.state = {
      ...INITIAL_READ_ALOUD_STATE,
      sentenceIndex: Math.max(0, this.pageSentences.length - 1),
      totalSentences: this.pageSentences.length,
      finishedChapter: true,
      aiCheckpointsStatus: this.aiCheckpoints.length > 0 ? "ready" : this.state.aiCheckpointsStatus,
      aiCheckpointsCount: this.aiCheckpoints.length,
    };
    this.emit();
  }

  private clearWordTimer(): void {
    if (this.wordFallbackDelayTimer !== null) {
      window.clearTimeout(this.wordFallbackDelayTimer);
      this.wordFallbackDelayTimer = null;
    }
    if (this.wordTimer !== null) {
      window.clearInterval(this.wordTimer);
      this.wordTimer = null;
    }
  }

  private stopActiveAudio(options: { abortTts?: "all" | "except-text"; keepTexts?: string[] } = {}): void {
    this.prefetchToken++;
    if (options.abortTts === "except-text") {
      this.ttsCache.abortAllExcept(
        options.keepTexts,
        this.settings.cloudVoiceName,
        this.settings.cloudTtsModel || undefined
      );
    } else {
      this.ttsCache.abortAll();
    }
    this.clearPrefetchTimer();
    this.releaseCloudAudio();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  /** Returns whether the loading state was showing. */
  private clearVoiceLoading(): boolean {
    if (this.voiceLoadingTimer !== null) {
      window.clearTimeout(this.voiceLoadingTimer);
      this.voiceLoadingTimer = null;
    }
    const wasLoading = this.state.voiceLoading;
    this.state.voiceLoading = false;
    return wasLoading;
  }

  private releaseCloudAudio(): void {
    this.clearWordTimer();
    this.clearVoiceLoading();
    if (this.cloudAudio) {
      this.cloudAudio.pause();
      this.cloudAudio.src = "";
      this.cloudAudio = null;
    }
    if (this.cloudObjectUrl) {
      URL.revokeObjectURL(this.cloudObjectUrl);
      this.cloudObjectUrl = null;
    }
  }

  private pauseExternalAudios(): void {
    if (typeof document === "undefined") return;
    for (const audio of Array.from(document.querySelectorAll("audio"))) {
      if (audio !== this.cloudAudio && !audio.paused) {
        audio.pause();
      }
    }
  }

  private emit(): void {
    this.onStateChange({ ...this.state });
  }
}

function clampRate(rate: number): number {
  return Math.max(0.6, Math.min(2.2, Number.isFinite(rate) ? rate : 1.0));
}

function normalizeHeading(text: string): string {
  return text.toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, " ").trim();
}

export function scrollArticleToHeading(articleEl: HTMLElement | null, headingText: string): boolean {
  if (!articleEl) return false;
  const targetNorm = normalizeHeading(headingText);
  if (!targetNorm) return false;
  const targetSlug = targetNorm.replace(/\s+/g, "-");
  const candidates = Array.from(articleEl.querySelectorAll("h1, h2, h3"));
  const match =
    candidates.find((el) => normalizeHeading(el.textContent ?? "") === targetNorm || el.id === targetSlug) ??
    candidates.find((el) => normalizeHeading(el.textContent ?? "").includes(targetNorm));
  if (!match) return false;
  match.scrollIntoView({ behavior: "smooth", block: "start" });
  return true;
}
