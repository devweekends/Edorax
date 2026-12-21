import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { CatalogCourseSummary } from "@/shared/api/catalog";
import type { MenteeDashboardViewModel } from "@/shared/api/learner";
import type { LearnerKudosView } from "@/shared/api/kudos";
import type { MyOrganizationsView } from "@/shared/api/organizations";
import { MenteeDashboard } from "@/components/learn/dashboard/mentee-dashboard";
import { requireLearnSurface } from "@/server/auth/guards";
import { getWorkspaceScope } from "@/server/auth/workspace-scope";
import { serverApiFetch } from "@/lib/api-server";
import { withoutGuidedTracks } from "@/lib/guided-labs";

export const metadata: Metadata = { title: "Home" };

export default async function MenteeDashboardPage() {
  const user = await requireLearnSurface();
  const preferredScope = await getWorkspaceScope(user.id);

  if (preferredScope !== "personal") {
    const myOrgs = await serverApiFetch<MyOrganizationsView>("/api/v1/organizations").catch(() => null);
    if (myOrgs?.organizations.some((org) => org.id === preferredScope)) {
      redirect(`/organizations/${encodeURIComponent(preferredScope)}`);
    }
  }

  const [model, kudos] = await Promise.all([
    serverApiFetch<MenteeDashboardViewModel>("/api/v1/learner/dashboard"),
    // Kudos are extra: an older API or a failure just hides the card.
    serverApiFetch<LearnerKudosView>("/api/v1/learner/kudos").catch(() => null),
  ]);

  // Only load starter catalog courses when the learner has no active courses yet, or when the
  // first-run walkthrough will suggest courses.
  const hasActiveCourse = model.courses.some((course) => course.state !== "DROPPED");
  const starterCourses = hasActiveCourse && !model.firstRun?.show
    ? []
    : await serverApiFetch<{ courses: CatalogCourseSummary[] }>("/api/v1/catalog")
        .then((catalog) => withoutGuidedTracks(catalog.courses))
        .catch(() => [] as CatalogCourseSummary[]);

  return <MenteeDashboard model={model} starterCourses={starterCourses} kudos={kudos} />;
}
