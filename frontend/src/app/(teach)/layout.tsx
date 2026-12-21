import type { TeachWorkspace } from "@/shared/api/teach";
import type { MyOrganizationsView } from "@/shared/api/organizations";
import { requireTeachSurface } from "@/server/auth/guards";
import { serverApiFetch } from "@/lib/api-server";
import { MentorWorkspaceSidebar } from "@/components/teach/mentor-workspace-sidebar";
import { signOutAction } from "@/server/auth/actions";
import { AppActivityTracker } from "@/components/app-activity-tracker";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { AccountSetupPrompt } from "@/components/auth/account-setup-prompt";

export default async function TeachLayout({ children }: { children: React.ReactNode }) {
  const user = await requireTeachSurface();
  const [workspace, myOrganizations] = await Promise.all([
    serverApiFetch<TeachWorkspace>("/api/v1/teach/workspace"),
    serverApiFetch<MyOrganizationsView>("/api/v1/organizations").catch(() => null),
  ]);
  const { courses, organizationCourses = [], instructorAccess } = workspace;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <AppActivityTracker />
      <NotificationCenter />
      <AccountSetupPrompt user={user} />
      <MentorWorkspaceSidebar
        courses={courses}
        organizationCourses={organizationCourses}
        user={user}
        instructorAccess={instructorAccess}
        organizations={myOrganizations?.organizations ?? []}
        signOutAction={signOutAction}
      />
      <main className="min-h-dvh lg:pl-60">
        <div className="mx-auto w-full max-w-[96rem] px-6 py-8 sm:px-10">{children}</div>
      </main>
    </div>
  );
}
