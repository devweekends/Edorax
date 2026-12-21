import type { Metadata } from "next";
import Link from "next/link";
import { Dot } from "@/components/brand/dot";
import { buttonVariants } from "@/components/ui/button";
import { MenteeCourseList } from "@/components/learn/dashboard/mentee-dashboard";
import { MyCoursesTabs } from "@/components/learn/my-courses-tabs";
import type { MenteeDashboardViewModel } from "@/shared/api/learner";
import type { MyClassesView } from "@/shared/api/classes";
import { requireLearnSurface } from "@/server/auth/guards";
import { serverApiFetch } from "@/lib/api-server";

export const metadata: Metadata = { title: "My learning" };

export default async function MenteeCoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await requireLearnSurface();
  const [{ tab }, model, myClasses] = await Promise.all([
    searchParams,
    serverApiFetch<MenteeDashboardViewModel>("/api/v1/learner/dashboard"),
    serverApiFetch<MyClassesView>("/api/v1/classes").catch(() => null),
  ]);
  const classCount = myClasses?.classes.length ?? 0;
  const archivedCourses = model.archivedCourses ?? [];
  const initialTab = tab === "archived" ? "archived" : "active";

  const subHeader = (
    <>
      {classCount > 0 ? (
        <p className="mt-6 text-base">
          You are in {classCount} {classCount === 1 ? "class" : "classes"}.{" "}
          <Link href="/my-classes" className="font-bold text-primary underline-offset-4 hover:underline">
            See my classes
          </Link>
        </p>
      ) : (
        <p className="mt-4 text-base text-muted-foreground">
          Teach a class?{" "}
          <Link href="/organizations" className="font-bold text-primary underline-offset-4 hover:underline">
            Create an organisation.
          </Link>
        </p>
      )}
    </>
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
      {model.courses.length > 0 || archivedCourses.length > 0 ? (
        <MyCoursesTabs
          key={initialTab}
          initialTab={initialTab}
          activeCount={model.courses.length}
          archivedCount={archivedCourses.length}
          subHeader={subHeader}
          activeContent={
            <MenteeCourseList
              courses={model.courses}
              showHeading={false}
              primaryCourseId={model.primaryCourse?.id}
            />
          }
          archivedContent={<MenteeCourseList courses={archivedCourses} showHeading={false} />}
        />
      ) : (
        <>
          <header>
            <h1 className="text-[32px] leading-tight tracking-[-0.035em] sm:text-[40px]">My learning</h1>
            <p className="mt-2 max-w-2xl text-lg text-muted-foreground">
              Pick up where you left off, review your lessons, or open a course you have joined.
            </p>
          </header>

          {subHeader}

          <div className="mt-8 flex flex-col items-center border border-border bg-card px-6 py-14 text-center">
            <Dot mood="sleep" size={112} />
            <h2 className="mt-4 text-xl tracking-[-0.02em]">You have not joined a course yet</h2>
            <p className="mt-2 max-w-sm text-base text-muted-foreground">
              Pick one from the list. If a mentor sent you a link, open it to join.
            </p>
            <Link href="/catalog" className={buttonVariants({ className: "mt-6" })}>
              Browse courses
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
