import { prisma } from "../../db/prisma.js";

export const SSO_REQUIRED_MESSAGE = "Your organization requires single sign-on. Use your company account to sign in.";

/**
 * True when this account may only sign in through its organization's SSO, so password, magic link
 * and Google sign-in are refused. Platform admins and the organization's admins are exempt, so a
 * broken identity provider cannot lock everyone out. MFA accounts are exempt because SSO never
 * links them, unless the identity provider has deactivated them.
 */
export async function isSsoRequired(user: { id: string; email: string; role: string; totpEnabledAt: Date | null }): Promise<boolean> {
  if (user.role === "ADMIN") return false;
  const domain = user.email.toLowerCase().split("@")[1];
  if (!domain) return false;
  const connection = await prisma.ssoConnection.findFirst({
    where: { domain, required: true, enabled: true, domainVerifiedAt: { not: null } },
    select: { id: true, organizationId: true },
  });
  if (!connection) return false;

  const member = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId: connection.organizationId, userId: user.id } },
    select: { role: true },
  });
  if (member?.role === "ADMIN") return false;
  if (!user.totpEnabledAt) return true;
  return (await prisma.scimUser.count({ where: { connectionId: connection.id, userId: user.id, active: false } })) > 0;
}
