import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import type { OrganizationRole, SsoConnection } from "../../generated/prisma/index.js";
import { safeRedirectTo } from "../../shared/lib/safe-redirect.js";
import type { SessionUser } from "../../types/auth.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import type { SsoConnectionBody } from "../../validations/sso.js";
import { decryptSecret, encryptSecret, parseEncryptionKey } from "../ai/credential-crypto.js";
import { recordOrganizationEvent } from "../organizations/audit.js";
import { requireOrganizationAdmin } from "../organizations/members.js";
import { homeRouteForRole } from "./access-rules.js";
import { startSession } from "./login.js";
import { toSessionUser } from "./session.js";
import type { OidcConfig, SsoProfile } from "./sso-oidc.js";

const redirectUri = () => `${env.APP_URL}/api/v1/auth/sso/callback`;
const txtValue = (token: string) => `edorax-verification=${token}`;

function encryptionKey(): Buffer {
  const key = parseEncryptionKey(env.SSO_ENCRYPTION_KEY);
  if (!key) throw new ConflictError("SSO is not set up on this server.", "SSO_NOT_CONFIGURED");
  return key;
}

/** What admins see. The client secret never leaves the server. */
function view(connection: SsoConnection | null) {
  if (!connection) return { connection: null, redirectUri: redirectUri() };
  const { secretCiphertext: _ciphertext, secretIv: _iv, secretAuthTag: _authTag, domainToken, scimTokenHash, ...rest } = connection;
  return { connection: { ...rest, hasScimToken: scimTokenHash !== null, domainRecord: txtValue(domainToken) }, redirectUri: redirectUri() };
}

export async function getConnection(user: SessionUser, organizationId: string) {
  await requireOrganizationAdmin(user, organizationId);
  return view(await prisma.ssoConnection.findUnique({ where: { organizationId } }));
}

export async function saveConnection(user: SessionUser, organizationId: string, input: SsoConnectionBody) {
  await requireOrganizationAdmin(user, organizationId);
  const existing = await prisma.ssoConnection.findUnique({ where: { organizationId } });
  const tenantId = input.provider === "ENTRA" ? input.tenantId!.toLowerCase() : null;
  if (!existing && !input.clientSecret) throw new ConflictError("Enter the client secret.");

  const secret = input.clientSecret ? encryptSecret(input.clientSecret, encryptionKey(), organizationId) : null;
  const providerChanged = !!existing && (existing.provider !== input.provider || existing.tenantId !== tenantId);
  const domainChanged = !!existing && existing.domain !== input.domain;
  const data = {
    provider: input.provider,
    clientId: input.clientId,
    tenantId,
    domain: input.domain,
    defaultRole: input.defaultRole,
    roleMappings: input.roleMappings,
    ...(secret ? { secretCiphertext: secret.ciphertext, secretIv: secret.iv, secretAuthTag: secret.authTag } : {}),
  };

  const saved = await prisma.$transaction(async (tx) => {
    // Subjects from another provider or tenant mean different people.
    if (providerChanged) await tx.ssoIdentity.deleteMany({ where: { connectionId: existing!.id } });
    if (!existing) {
      return tx.ssoConnection.create({
        data: { ...data, organizationId, domainToken: randomBytes(24).toString("base64url"), secretCiphertext: secret!.ciphertext, secretIv: secret!.iv, secretAuthTag: secret!.authTag },
      });
    }
    return tx.ssoConnection.update({
      where: { id: existing.id },
      data: {
        ...data,
        lastError: null,
        ...(providerChanged || domainChanged ? { required: false, lastSuccessAt: null } : {}),
        ...(domainChanged ? { domainVerifiedAt: null, enabled: false, scimTokenHash: null, domainToken: randomBytes(24).toString("base64url") } : {}),
      },
    });
  });
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "sso.saved", summary: `Saved ${input.provider} single sign-on for ${input.domain}.`, metadata: { provider: input.provider, domain: input.domain } });
  return view(saved);
}

export async function verifyDomain(user: SessionUser, organizationId: string) {
  await requireOrganizationAdmin(user, organizationId);
  const connection = await prisma.ssoConnection.findUnique({ where: { organizationId } });
  if (!connection) throw new NotFoundError("Set up single sign-on first.");
  const records = await resolveTxt(connection.domain).catch(() => [] as string[][]);
  if (!records.some((parts) => parts.join("") === txtValue(connection.domainToken))) {
    throw new ConflictError("The DNS TXT record was not found yet. DNS changes can take a while.", "SSO_DOMAIN_UNVERIFIED");
  }
  const taken = await prisma.ssoConnection.count({ where: { domain: connection.domain, domainVerifiedAt: { not: null }, id: { not: connection.id } } });
  if (taken) throw new ConflictError("Another organization has already verified this domain.", "DOMAIN_IN_USE");
  const saved = await prisma.ssoConnection.update({ where: { id: connection.id }, data: { domainVerifiedAt: new Date() } });
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "sso.domain-verified", summary: `Verified ${connection.domain} for single sign-on.`, metadata: { domain: connection.domain } });
  return view(saved);
}

export async function setEnabled(user: SessionUser, organizationId: string, enabled: boolean) {
  await requireOrganizationAdmin(user, organizationId);
  const connection = await prisma.ssoConnection.findUnique({ where: { organizationId } });
  if (!connection) throw new NotFoundError("Set up single sign-on first.");
  if (enabled && !connection.domainVerifiedAt) throw new ConflictError("Verify the domain before turning single sign-on on.", "SSO_DOMAIN_UNVERIFIED");
  const saved = await prisma.ssoConnection.update({ where: { id: connection.id }, data: { enabled, ...(enabled ? {} : { required: false }) } });
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "sso.toggled", summary: `Turned single sign-on ${enabled ? "on" : "off"}.`, metadata: { enabled } });
  return view(saved);
}

/** Turning this on signs out everyone it applies to, so they come back through SSO. */
export async function setRequired(user: SessionUser, organizationId: string, required: boolean) {
  await requireOrganizationAdmin(user, organizationId);
  const connection = await prisma.ssoConnection.findUnique({ where: { organizationId } });
  if (!connection) throw new NotFoundError("Set up single sign-on first.");
  // A successful sign-in proves the configuration works before other methods are closed.
  if (required && (!connection.enabled || !connection.lastSuccessAt)) {
    throw new ConflictError("Turn SSO on and sign in with it once before making it mandatory.", "SSO_NOT_TESTED");
  }
  const saved = await prisma.ssoConnection.update({ where: { id: connection.id }, data: { required } });
  if (required) {
    // Same exemptions as isSsoRequired.
    await prisma.session.deleteMany({
      where: {
        user: {
          email: { endsWith: `@${connection.domain}` },
          role: { not: "ADMIN" },
          totpEnabledAt: null,
          organizationMemberships: { none: { organizationId, role: "ADMIN" } },
        },
      },
    });
  }
  await recordOrganizationEvent({ organizationId, actorId: user.id, action: "sso.required", summary: `Made single sign-on ${required ? "mandatory" : "optional"}.`, metadata: { required } });
  return view(saved);
}

// ─── Sign in ─────────────────────────────────────────────────────────────────

export async function findConnection(where: { id: string } | { domain: string }) {
  return prisma.ssoConnection.findFirst({ where: { ...where, enabled: true, domainVerifiedAt: { not: null } } });
}

export function oidcConfig(connection: SsoConnection): OidcConfig {
  const clientSecret = decryptSecret(
    { ciphertext: connection.secretCiphertext, iv: connection.secretIv, authTag: connection.secretAuthTag },
    encryptionKey(),
    connection.organizationId,
  );
  return { provider: connection.provider, clientId: connection.clientId, clientSecret, tenantId: connection.tenantId, domain: connection.domain, redirectUri: redirectUri() };
}

/** The role from the organization's mapping rules; the strongest match wins. */
export function mapRole(claims: string[], mappings: Record<string, OrganizationRole>, fallback: OrganizationRole): OrganizationRole {
  const matched = claims.map((claim) => mappings[claim]);
  return (["ADMIN", "MENTOR", "LEARNER"] as const).find((role) => matched.includes(role)) ?? fallback;
}

export async function signInWithSso(connection: SsoConnection, profile: SsoProfile, redirectTo?: string) {
  const key = { connectionId: connection.id, subject: profile.subject };
  const identity = await prisma.ssoIdentity.findUnique({ where: { connectionId_subject: key }, include: { user: true } });
  const existing = identity?.user ?? (await prisma.user.findUnique({ where: { email: profile.email } }));

  if (existing?.suspendedAt) return { ok: false as const, reason: "suspended" };
  // MFA accounts and platform admins are never taken over by an organization's provider.
  if (existing && (existing.totpEnabledAt || existing.role === "ADMIN")) return { ok: false as const, reason: "password-required" };
  // Deactivated by the identity provider through SCIM.
  if (existing && (await prisma.scimUser.count({ where: { connectionId: connection.id, userId: existing.id, active: false } }))) {
    return { ok: false as const, reason: "deactivated" };
  }

  let record = existing;
  if (!record) {
    record = await prisma.user.create({
      data: { email: profile.email, name: profile.name, emailVerified: new Date(), role: "MENTEE", profile: { create: { timezone: "UTC", skills: [] } } },
    });
  } else if (!record.emailVerified) {
    // Whoever set a password on an unconfirmed address may not own it.
    await prisma.session.deleteMany({ where: { userId: record.id } });
    record = await prisma.user.update({ where: { id: record.id }, data: { emailVerified: new Date(), passwordHash: null } });
  }

  await prisma.ssoIdentity.upsert({ where: { connectionId_subject: key }, create: { ...key, userId: record.id }, update: { lastLoginAt: new Date() } });
  await syncMembership(connection, record.id, profile.roleClaims);
  await prisma.ssoConnection.update({ where: { id: connection.id }, data: { lastSuccessAt: new Date(), lastError: null } });

  const { user, session } = await startSession(toSessionUser(record));
  return { ok: true as const, session, redirectTo: safeRedirectTo(redirectTo) ?? homeRouteForRole(user.role) };
}

async function syncMembership(connection: SsoConnection, userId: string, claims: string[]) {
  const { organizationId } = connection;
  const mappings = connection.roleMappings as Record<string, OrganizationRole>;
  const role = mapRole(claims, mappings, connection.defaultRole);
  const where = { organizationId_userId: { organizationId, userId } };
  const member = await prisma.organizationMember.findUnique({ where });

  if (!member) {
    await prisma.organizationMember.create({ data: { organizationId, userId, role } });
  } else if (Object.keys(mappings).length && member.role !== role) {
    // Never leave an organization without an admin.
    if (member.role === "ADMIN" && (await prisma.organizationMember.count({ where: { organizationId, role: "ADMIN" } })) <= 1) return;
    await prisma.organizationMember.update({ where, data: { role } });
  } else {
    return;
  }
  await recordOrganizationEvent({ organizationId, actorId: userId, action: "sso.member-synced", summary: `Single sign-on set the role to ${role}.`, metadata: { userId, role } });
}
