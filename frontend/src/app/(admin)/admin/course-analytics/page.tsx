import type { AdminCoursesView } from "@/shared/api/admin";
import {
  COURSE_ANALYTICS_CATEGORIES,
  COURSE_ANALYTICS_RANGES,
  COURSE_ANALYTICS_SORTS,
  type CourseAnalyticsView,
} from "@/shared/api/course-analytics";
import { serverApiFetch } from "@/lib/api-server";
import { AdminCourseAnalytics } from "@/components/admin/admin-course-analytics";

const pick = <T extends string>(allowed: readonly T[], value: string | undefined): T | undefined =>
  allowed.find((entry) => entry === value);

const isDay = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);

export default async function AdminCourseAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const from = isDay(params.from);
  const to = isDay(params.to);
  const custom = Boolean(from && to);
  const range = pick(COURSE_ANALYTICS_RANGES, params.range) ?? "30";
  const category = pick(COURSE_ANALYTICS_CATEGORIES, params.category);
  const sort = pick(COURSE_ANALYTICS_SORTS, params.sort) ?? "enrollments";
  const courseId = params.courseId?.trim() || undefined;

  const query = new URLSearchParams();
  if (custom) {
    query.set("from", from!);
    query.set("to", to!);
  } else {
    query.set("range", range);
  }
  if (courseId) query.set("courseId", courseId);
  if (category) query.set("category", category);
  query.set("sort", sort);

  // The course picker reuses the existing admin catalog API (newest 100 courses).
  const [analytics, catalog] = await Promise.all([
    serverApiFetch<CourseAnalyticsView>(`/api/v1/admin/course-analytics?${query.toString()}`),
    serverApiFetch<AdminCoursesView>("/api/v1/admin/courses?pageSize=100"),
  ]);

  return (
    <AdminCourseAnalytics
      analytics={analytics}
      courseOptions={catalog.courses.map((course) => ({ id: course.id, title: course.title }))}
      selected={{ range, from: custom ? from : undefined, to: custom ? to : undefined, courseId, category, sort }}
    />
  );
}
