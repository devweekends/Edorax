import { prisma } from "../../db/prisma.js";
import { ForbiddenError } from "../../utils/errors.js";
import type { SessionUser } from "../../types/auth.js";
import { canAccessTeachSurface } from "../auth/access-rules.js";
import type { BuilderScope } from "../../shared/ai-builder/api.js";

/**
 * Whose work area on the engine this instructor builds in. Decided here from the signed-in user,
 * never from a request field the user controls:
 *
 *  - An org admin or mentor builds for an organisation they belong to (the one they ask for, if
 *    they belong to it, else their oldest membership).
 *  - A platform instructor with no organisation builds in a personal area (`user:<id>`).
 *
 * Everything the engine stores (sources, knowledge bases, runs) is kept per scope id.
 */
export async function resolveBuilderScope(user: SessionUser, requestedOrganizationId?: string): Promise<BuilderScope> {
  const memberships = await prisma.organizationMember.findMany({
    where: { userId: user.id, role: { in: ["ADMIN", "MENTOR"] } },
    orderBy: { createdAt: "asc" },
    select: { organization: { select: { id: true, name: true } } },
  });
  if (memberships.length) {
    const chosen = memberships.find((m) => m.organization.id === requestedOrganizationId) ?? memberships[0]!;
    return { kind: "organization", id: chosen.organization.id, name: chosen.organization.name };
  }
  if (canAccessTeachSurface(user)) {
    return { kind: "personal", id: `user:${user.id}`, name: user.name ?? "My courses" };
  }
  throw new ForbiddenError("The AI course builder is for instructors and organization mentors.", "AI_BUILDER_FORBIDDEN");
}
