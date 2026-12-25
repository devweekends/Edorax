import type { Role } from "../../generated/prisma/index.js";
import type { ActiveSurface } from "../../shared/lib/active-surface.js";

// Pure authorization decisions, deliberately free of any Next.js/Auth.js/Prisma
// runtime imports so they're trivial to unit test — see guards.test.ts and
// guards.test.ts. `guards.ts` wraps these with the actual
// auth()/redirect()/database calls.

export function canAccessRole(userRole: Role, allowed: readonly Role[]): boolean {
  return allowed.includes(userRole);
}

export function canAccessLearnSurface(user: { role: Role }): boolean {
  return ["MENTEE", "MENTOR", "ADMIN"].includes(user.role);
}

export function canAccessTeachSurface(user: { role: Role }): boolean {
  return user.role === "MENTOR" || user.role === "ADMIN";
}

export function surfaceHomeRoute(surface: ActiveSurface): string {
  return surface === "teach" ? "/workspace" : "/dashboard";
}

export function isMentorOfCourse(
  userId: string,
  userRole: Role,
  course: { mentorId: string; organizationId?: string | null }
): boolean {
  return userRole === "ADMIN" || (userRole === "MENTOR" && !course.organizationId && course.mentorId === userId);
}

export function homeRouteForRole(role: Role): string {
  switch (role) {
    case "MENTOR":
      return "/workspace";
    case "ADMIN":
      return "/admin";
    case "MENTEE":
      return "/dashboard";
  }
}
