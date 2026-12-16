"use server";

import { redirect } from "next/navigation";
import { canAccessLearnSurface, requireVerifiedUser } from "@/server/auth/guards";
import { setActiveSurfaceCookie } from "@/server/auth/surface";
import { setWorkspaceScopeCookie } from "@/server/auth/workspace-scope";

/** Switch between Personal learning and a specific Organization workspace, remembering preference. */
export async function switchWorkspaceScopeAction(scope: string) {
  const user = await requireVerifiedUser();
  const normalized = scope.trim() || "personal";

  if (normalized === "personal") {
    await setWorkspaceScopeCookie(user.id, "personal");
    if (canAccessLearnSurface(user)) {
      await setActiveSurfaceCookie("learn");
    }
    redirect("/dashboard");
  }

  await setWorkspaceScopeCookie(user.id, normalized);
  redirect(`/organizations/${encodeURIComponent(normalized)}`);
}

/** Silently record the active workspace preference when navigating directly to an organization. */
export async function rememberWorkspaceScopeAction(scope: string) {
  const user = await requireVerifiedUser();
  const normalized = scope.trim() || "personal";
  await setWorkspaceScopeCookie(user.id, normalized);
}
