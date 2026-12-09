import type { MentorCoursesView } from "@/shared/api/teach";
import type { BuilderStatus } from "@/shared/ai-builder/api";
import { requireTeachSurface } from "@/server/auth/guards";
import { serverApiFetch } from "@/lib/api-server";
import { CoursesHeader } from "@/components/teach/courses/courses-header";
import { CoursesSummary } from "@/components/teach/courses/courses-summary";
import { CoursesEmptyState } from "@/components/teach/courses/courses-empty-state";
import { CourseBrowser } from "@/components/teach/courses/course-browser";

export default async function MentorCourseListPage() {
  await requireTeachSurface();
  const [view, builder] = await Promise.all([
    serverApiFetch<MentorCoursesView>("/api/v1/teach/courses"),
    // The AI option is a bonus: if its status cannot be read, the page still works without it.
    serverApiFetch<BuilderStatus>("/api/v1/teach/ai-builder/status").catch(() => null),
  ]);

  return <div className="mx-auto max-w-7xl space-y-8">
    <CoursesHeader courseCount={view.summary.totalCourses} pendingReviews={view.summary.pendingReviews} aiBuilderEnabled={Boolean(builder?.enabled)} />
    {view.courses.length ? <><CoursesSummary summary={view.summary} /><CourseBrowser courses={view.courses} /></> : <CoursesEmptyState />}
  </div>;
}
