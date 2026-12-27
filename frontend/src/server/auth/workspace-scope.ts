import "server-only";
import { cookies } from "next/headers";

export const WORKSPACE_SCOPE_COOKIE = "edorax-workspace-scope";

export type WorkspaceScope = "personal" | string;

/** Read the user's last selected workspace ("personal" or an organizationId). */
export async function getWorkspaceScope(userId: string): Promise<WorkspaceScope> {
  const jar = await cookies();
  const raw = jar.get(WORKSPACE_SCOPE_COOKIE)?.value;
  if (!raw) return "personal";
  const sep = raw.indexOf(":");
  if (sep <= 0) return "personal";
  const ownerId = raw.slice(0, sep);
  const scope = raw.slice(sep + 1);
  if (ownerId !== userId || !scope) return "personal";
  return scope;
}

/** Persist whether the user was last working in their personal account or an organization. */
export async function setWorkspaceScopeCookie(userId: string, scope: WorkspaceScope) {
  const jar = await cookies();
  const value = `${userId}:${scope || "personal"}`;
  jar.set(WORKSPACE_SCOPE_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}
