import { createHash } from "node:crypto";

// Organization SSO: OpenID Connect authorization-code flow with PKCE. Pure helpers, no database.
// The ID token comes straight from the provider's token endpoint over TLS, so it is checked by its
// claims (same approach as services/auth/google-oauth.ts).

export type SsoProviderName = "GOOGLE" | "ENTRA";
export type OidcConfig = { provider: SsoProviderName; clientId: string; clientSecret: string; tenantId: string | null; domain: string; redirectUri: string };
export type SsoFlow = { connectionId: string; state: string; verifier: string; nonce: string; redirectTo?: string };
export type SsoProfile = { subject: string; email: string; name: string | null; roleClaims: string[] };

export class SsoError extends Error {}

function endpoints(config: OidcConfig) {
  if (config.provider === "GOOGLE") {
    return {
      authorize: "https://accounts.google.com/o/oauth2/v2/auth",
      token: "https://oauth2.googleapis.com/token",
      issuers: ["https://accounts.google.com", "accounts.google.com"],
    };
  }
  const base = `https://login.microsoftonline.com/${config.tenantId}`;
  return { authorize: `${base}/oauth2/v2.0/authorize`, token: `${base}/oauth2/v2.0/token`, issuers: [`${base}/v2.0`] };
}

export function authorizeUrl(config: OidcConfig, flow: SsoFlow): string {
  const url = new URL(endpoints(config).authorize);
  const params = {
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
    ...(config.provider === "GOOGLE" ? { hd: config.domain } : {}),
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

export async function exchangeCode(config: OidcConfig, code: string, verifier: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const response = await fetchImpl(endpoints(config).token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {
    throw new SsoError("The identity provider could not be reached");
  });
  const body = (await response.json().catch(() => null)) as { id_token?: unknown; error?: unknown } | null;
  if (!response.ok || typeof body?.id_token !== "string") {
    throw new SsoError(`Token exchange failed (${response.status}${typeof body?.error === "string" ? `: ${body.error}` : ""})`);
  }
  return body.id_token;
}

export function readIdToken(idToken: string, config: OidcConfig, nonce: string, now = Date.now()): SsoProfile {
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new SsoError("The ID token could not be read");
  }
  if (typeof claims.iss !== "string" || !endpoints(config).issuers.includes(claims.iss)) throw new SsoError("Wrong issuer");
  if (![claims.aud].flat().includes(config.clientId)) throw new SsoError("The ID token is for another app");
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= now) throw new SsoError("The ID token has expired");
  if (claims.nonce !== nonce) throw new SsoError("Nonce does not match");
  if (typeof claims.sub !== "string" || !claims.sub) throw new SsoError("No subject in the ID token");

  const rawEmail = claims.email ?? (config.provider === "ENTRA" ? claims.preferred_username : undefined);
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  // The organization only vouches for addresses on the domain it proved it owns.
  if (email.split("@").length !== 2 || email.split("@")[1] !== config.domain) throw new SsoError("The email is not on the organization's domain");

  if (config.provider === "GOOGLE") {
    if (claims.email_verified !== true && claims.email_verified !== "true") throw new SsoError("Google has not verified this email");
    if (claims.hd !== config.domain) throw new SsoError("Not a Workspace account of this organization");
  } else if (claims.tid !== config.tenantId) {
    throw new SsoError("Wrong Microsoft tenant");
  }

  return {
    subject: claims.sub,
    email,
    name: typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : null,
    roleClaims: [claims.roles, claims.groups].flat().filter((value): value is string => typeof value === "string"),
  };
}
