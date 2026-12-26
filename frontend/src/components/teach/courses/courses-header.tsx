import Link from "next/link";
import { Gauge } from "lucide-react";
import { CourseCreationDialog } from "./course-creation-dialog";

export function CoursesHeader({ courseCount, pendingReviews, aiBuilderEnabled }: { courseCount: number; pendingReviews: number; aiBuilderEnabled: boolean }) {
  return <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
    <div className="max-w-2xl">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Mentor workspace</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Your courses</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Monitor learner progress, handle reviews, and keep every course moving from one focused workspace.</p>
      <p className="mt-3 text-xs font-medium text-muted-foreground">{courseCount} course{courseCount === 1 ? "" : "s"}{pendingReviews > 0 ? ` · ${pendingReviews} answers to check` : ""}</p>
      <Link href="/courses-overview" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-2 hover:underline">
        <Gauge className="size-4" aria-hidden /> Compare all courses: learners and scores
      </Link>
    </div>
    <CourseCreationDialog aiBuilderEnabled={aiBuilderEnabled} />
  </header>;
}
