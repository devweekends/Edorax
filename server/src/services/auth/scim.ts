import { createHash, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import type { SsoConnection } from "../../generated/prisma/index.js";
import type { SessionUser } from "../../types/auth.js";
import { ConflictError } from "../../utils/errors.js";
import { recordOrganizationEvent } from "../organizations/audit.js";
import { requireOrganizationAdmin } from "../organizations/members.js";
import type { ScimChange } from "./scim-protocol.js";

export class ScimError extends Error {
  constructor(readonly status: number, message: string, readonly scimType?: string) {
    super(message);
  }
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Makes a new token and replaces the old one. It is returned once. */
export async function issueScimToken(user: SessionUser, organizationId: string) {
  await requireOrganizationAdmin(user, organizationId);
  const connection = await prisma.ssoConnection.findUnique({ where: { organizationId } });
  if (!connection?.domainVerifiedAt) throw new ConflictError("Verify the domain first.", "SSO_DOMAIN_UNVERIFIED");
  const token = randomBytes(32).toString("base64url");
  await prisma.ssoConnection.update({ where: { id: connection.id }, data: { scimTokenHash: hash(token) } });
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "scim.token-issued", summary: "Created a new SCIM token." });
  return { token, baseUrl: `${env.APP_URL}/api/v1/scim/v2` };
}

export async function authenticateScim(header: string | undefined): Promise<SsoConnection> {
  const token = /^Bearer (.+)$/i.exec(header ?? "")?.[1];
  const connection = token ? await prisma.ssoConnection.findFirst({ where: { scimTokenHash: hash(token), domainVerifiedAt: { not: null } } }) : null;
  if (!connection) throw new ScimError(401, "Invalid token");
  return connection;
}

function assertDomain(connection: SsoConnection, userName: string) {
  const [local, domain, extra] = userName.split("@");
  if (!local || extra !== undefined || domain !== connection.domain) throw new ScimError(400, "userName must be an email on the verified domain", "invalidValue");
}

export async function findScimUser(connection: SsoConnection, id: string) {
  const row = await prisma.scimUser.findFirst({ where: { id, connectionId: connection.id } });
  if (!row) throw new ScimError(404, "User not found");
  return row;
}

export async function createScimUser(connection: SsoConnection, input: ScimChange) {
  const { userName, externalId, active = true } = input;
  if (!userName) throw new ScimError(400, "userName is required", "invalidValue");
  assertDomain(connection, userName);

  let user = await prisma.user.findUnique({ where: { email: userName } });
  if (user?.role === "ADMIN") throw new ScimError(403, "This account cannot be managed by SCIM");
  if (user && (await prisma.scimUser.count({ where: { connectionId: connection.id, userId: user.id } }))) {
    throw new ScimError(409, "User already exists", "uniqueness");
  }
  if (!user) {
    user = await prisma.user.create({
      data: { email: userName, emailVerified: new Date(), role: "MENTEE", profile: { create: { timezone: "UTC", skills: [] } } },
    });
  } else if (!user.emailVerified) {
    await prisma.session.deleteMany({ where: { userId: user.id } });
    await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date(), passwordHash: null } });
  }

  const row = await prisma.scimUser.create({ data: { connectionId: connection.id, userId: user.id, userName, externalId, active } });
  await applyAccess(connection, user.id, active);
  return row;
}

export async function updateScimUser(connection: SsoConnection, id: string, change: ScimChange) {
  const current = await findScimUser(connection, id);
  if (change.userName) assertDomain(connection, change.userName);
  const row = await prisma.scimUser.update({ where: { id: current.id }, data: change });
  if (change.active !== undefined && change.active !== current.active) await applyAccess(connection, row.userId, row.active);
  return row;
}

/** DELETE deactivates and keeps the record, so a later SSO sign-in stays blocked. */
export async function deactivateScimUser(connection: SsoConnection, id: string) {
  await updateScimUser(connection, id, { active: false });
}

async function applyAccess(connection: SsoConnection, userId: string, active: boolean) {
  const { organizationId } = connection;
  const member = await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  if (active) {
    if (!member) await prisma.organizationMember.create({ data: { organizationId, userId, role: connection.defaultRole } });
  } else {
    await prisma.session.deleteMany({ where: { userId } });
    // The last admin keeps the membership, so the organization is not left without one.
    const lastAdmin = member?.role === "ADMIN" && (await prisma.organizationMember.count({ where: { organizationId, role: "ADMIN" } })) <= 1;
    if (member && !lastAdmin) await prisma.organizationMember.delete({ where: { id: member.id } });
  }
  await recordOrganizationEvent({ organizationId, action: active ? "scim.activated" : "scim.deactivated", summary: `Identity provider ${active ? "activated" : "deactivated"} a user.`, metadata: { userId } });
}
