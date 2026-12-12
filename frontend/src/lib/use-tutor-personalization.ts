"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import type {
  TutorConfidenceLevel,
  TutorPersonalizationProfile,
  TutorPersonalizationView,
} from "@/shared/api/learner";

let cachedPersonalization: TutorPersonalizationView | null = null;
let inflightLoad: Promise<TutorPersonalizationView> | null = null;

/** Loads and syncs Postgres-backed AI Tutor personalization, mastery, and reading bookmarks. */
export function useTutorPersonalization(enabled: boolean) {
  const [data, setData] = useState<TutorPersonalizationView | null>(() => cachedPersonalization);
  const [saving, setSaving] = useState(false);
  const bookmarkTimerRef = useRef<number | null>(null);
  const lastBookmarkKeyRef = useRef<string>("");

  useEffect(() => {
    if (!enabled || cachedPersonalization) return;
    let active = true;
    const task =
      inflightLoad ??
      apiFetch<TutorPersonalizationView>("/api/v1/learner/tutor-personalization").finally(() => {
        if (inflightLoad === task) inflightLoad = null;
      });
    inflightLoad = task;

    void task
      .then((next) => {
        cachedPersonalization = next;
        if (active) setData(next);
      })
      .catch(() => {
        // Non-blocking: AI Tutor still works cleanly if personalization fails to load.
      });

    return () => {
      active = false;
    };
  }, [enabled]);

  useEffect(() => {
    return () => {
      if (bookmarkTimerRef.current !== null) {
        window.clearTimeout(bookmarkTimerRef.current);
      }
    };
  }, []);

  const saveProfile = useCallback(async (profile: TutorPersonalizationProfile): Promise<boolean> => {
    setSaving(true);
    try {
      const next = await apiFetch<TutorPersonalizationView>("/api/v1/learner/tutor-personalization", {
        method: "PUT",
        json: profile,
      });
      cachedPersonalization = next;
      setData(next);
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  const recordOutcome = useCallback(
    (input: {
      topic: string;
      correct: boolean;
      confidence?: TutorConfidenceLevel;
      misconception?: string;
    }) => {
      const cleanTopic = input.topic.trim();
      if (!enabled || !cleanTopic) return;
      const cleanMisconception = input.misconception?.replace(/\s+/g, " ").trim();
      void apiFetch<TutorPersonalizationView>("/api/v1/learner/tutor-personalization/mastery", {
        method: "POST",
        json: {
          topic: cleanTopic.slice(0, 80),
          correct: input.correct,
          ...(input.confidence ? { confidence: input.confidence } : {}),
          ...(cleanMisconception ? { misconception: cleanMisconception.slice(0, 220) } : {}),
        },
      })
        .then((next) => {
          cachedPersonalization = next;
          setData(next);
        })
        .catch(() => {
          // Ignore background mastery telemetry errors.
        });
    },
    [enabled]
  );

  const clearMastery = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    try {
      const next = await apiFetch<TutorPersonalizationView>(
        "/api/v1/learner/tutor-personalization/mastery",
        { method: "DELETE" }
      );
      cachedPersonalization = next;
      setData(next);
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  const saveBookmark = useCallback(
    (input: { chapterId: string; sentenceIndex: number; totalSentences: number }) => {
      if (!enabled || input.sentenceIndex < 1 || input.totalSentences < 3) return;
      const key = `${input.chapterId}:${input.sentenceIndex}`;
      if (key === lastBookmarkKeyRef.current) return;
      lastBookmarkKeyRef.current = key;

      if (bookmarkTimerRef.current !== null) {
        window.clearTimeout(bookmarkTimerRef.current);
      }
      bookmarkTimerRef.current = window.setTimeout(() => {
        bookmarkTimerRef.current = null;
        void apiFetch<TutorPersonalizationView>("/api/v1/learner/tutor-personalization/bookmark", {
          method: "PUT",
          json: input,
        })
          .then((next) => {
            cachedPersonalization = next;
            setData(next);
          })
          .catch(() => {
            // Non-blocking bookmark sync.
          });
      }, 2500);
    },
    [enabled]
  );

  return {
    data,
    saving,
    saveProfile,
    recordOutcome,
    clearMastery,
    saveBookmark,
  };
}

export type TutorPersonalizationState = ReturnType<typeof useTutorPersonalization>;
