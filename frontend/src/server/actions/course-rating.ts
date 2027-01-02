"use server";

import { revalidatePath } from "next/cache";
import { ApiError } from "@/lib/api-client";
import { serverApiFetch } from "@/lib/api-server";
import type { CourseReviewsView } from "@/components/learn/course-reviews-parts";

export type CourseRatingView = {
  rating: number;
  review: string | null;
  /** Tapped reasons, keys from COURSE_REVIEW_TAGS. */
  tags?: string[];
  updatedAt: string;
  /** True when this save was the last thing missing and the course is now completed. */
  courseCompleted?: boolean;
};

export async function saveCourseRatingAction(raw: {
  courseSlug: string;
  rating: number;
  review?: string | null;
  /** Leave out to keep the reasons already saved. */
  tags?: string[];
}) {
  try {
    const data = await serverApiFetch<CourseRatingView>(
      `/api/v1/courses/${encodeURIComponent(raw.courseSlug)}/rating`,
      { method: "PUT", json: { rating: raw.rating, review: raw.review, ...(raw.tags ? { tags: raw.tags } : {}) } }
    );
    // The public catalog page shows this rating and review, so refresh it right away.
    revalidatePath(`/catalog/${raw.courseSlug}`);
    return { ok: true as const, data };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false as const, error: error.message };
    throw error;
  }
}

/** One page of public reviews for the catalog course page and its "all reviews" pop-up (star filter and search included). */
export async function loadCourseReviewsAction(raw: {
  courseSlug: string;
  page: number;
  pageSize?: number;
  stars?: number | null;
  q?: string;
}) {
  const page = Math.max(1, Math.floor(raw.page) || 1);
  const pageSize = Math.min(20, Math.max(1, Math.floor(raw.pageSize ?? 4) || 4));
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (raw.stars && raw.stars >= 1 && raw.stars <= 5) params.set("stars", String(Math.floor(raw.stars)));
  const q = raw.q?.trim().slice(0, 100);
  if (q) params.set("q", q);
  try {
    const data = await serverApiFetch<CourseReviewsView>(
      `/api/v1/catalog/${encodeURIComponent(raw.courseSlug)}/reviews?${params.toString()}`
    );
    return { ok: true as const, data };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false as const, error: error.message };
    return { ok: false as const, error: "Could not load reviews. Check your connection and try again." };
  }
}

/** Remember "Not now" so the full prompt does not come back on the next visit. */
export async function dismissCourseRatingAction(raw: { courseSlug: string }) {
  try {
    await serverApiFetch(`/api/v1/courses/${encodeURIComponent(raw.courseSlug)}/rating/dismiss`, {
      method: "POST",
    });
    return { ok: true as const };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false as const, error: error.message };
    throw error;
  }
}
