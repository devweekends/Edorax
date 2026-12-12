const CHILD_OR_NOVELTY_VOICE_RE = /\b(ana|child|kid|junior|boy|girl|baby|toddler|chipmunk)\b/i;

export function isChildOrNoveltyVoice(voice: Pick<SpeechSynthesisVoice, "name" | "voiceURI">): boolean {
  const combined = `${voice.name || ""} ${voice.voiceURI || ""}`;
  return CHILD_OR_NOVELTY_VOICE_RE.test(combined);
}

/** Filters SpeechSynthesis voices to English locales (`en`, `en-US`, `en-GB`, etc.). */
export function filterEnglishVoices<T extends Pick<SpeechSynthesisVoice, "lang">>(
  voices: readonly T[]
): T[] {
  return voices.filter((voice) => /^en(?:[-_]|$)/i.test(voice.lang));
}

/** Selects the learner's chosen browser voice or falls back to the cleanest non-child English voice. */
export function pickPreferredBrowserVoice(
  voices: SpeechSynthesisVoice[],
  preferredUri?: string
): SpeechSynthesisVoice | undefined {
  if (!voices || voices.length === 0) return undefined;

  const trimmed = preferredUri?.trim();
  if (trimmed) {
    const match = voices.find((v) => v.voiceURI === trimmed);
    if (match) return match;
  }

  const adultVoices = voices.filter((v) => !isChildOrNoveltyVoice(v));
  const pool = adultVoices.length > 0 ? adultVoices : voices;

  return (
    pool.find((v) => v.default && v.localService) ??
    pool.find((v) => v.default) ??
    pool.find((v) => v.localService && /^en\b/i.test(v.lang)) ??
    pool.find((v) => v.localService) ??
    pool.find((v) => /^en\b/i.test(v.lang)) ??
    pool[0]
  );
}
