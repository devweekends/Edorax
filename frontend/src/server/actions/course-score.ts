"use server";

import { ApiError } from "@/lib/api-client";
import { serverApiFetch } from "@/lib/api-server";
import type { ChapterScoreView, CourseScoreView } from "@/shared/api/course-scores";

/** Save the learner's required 1 to 10 score for the last two chapters, with tapped reasons and or words. */
export async function saveChapterScoreAction(raw: {
  courseSlug: string;
  chapterId: string;
  score: number;
  comment: string;
  tags: string[];
}) {
  try {
    const data = await serverApiFetch<ChapterScoreView>(`/api/v1/courses/${encodeURIComponent(raw.courseSlug)}/chapter-score`, {
      method: "PUT",
      json: { chapterId: raw.chapterId, score: raw.score, comment: raw.comment, tags: raw.tags },
    });
    return { ok: true as const, data };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false as const, error: error.message };
    throw error;
  }
}

/** "Not now" on the quick score: the pair is not asked about again, and the next card comes two chapters later. */
export async function snoozeChapterScoreAction(raw: { courseSlug: string; chapterId: string }) {
  try {
    await serverApiFetch<{ snoozed: true }>(`/api/v1/courses/${encodeURIComponent(raw.courseSlug)}/chapter-score/snooze`, {
      method: "POST",
      json: { chapterId: raw.chapterId },
    });
    return { ok: true as const };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false as const, error: error.message };
    throw error;
  }
}

/** Save or update the learner's required 1 to 10 score and written comment for a course. */
export async function saveCourseScoreAction(raw: { courseSlug: string; score: number; comment: string }) {
  try {
    const data = await serverApiFetch<CourseScoreView>(`/api/v1/courses/${encodeURIComponent(raw.courseSlug)}/score`, {
      method: "PUT",
      json: { score: raw.score, comment: raw.comment },
    });
    return { ok: true as const, data };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false as const, error: error.message };
    throw error;
  }
}
