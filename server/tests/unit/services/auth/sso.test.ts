import { describe, expect, it } from "vitest";
import { readIdToken, type OidcConfig } from "../../../../src/services/auth/sso-oidc.js";
import { readFilter, readPatch } from "../../../../src/services/auth/scim-protocol.js";

const config: OidcConfig = { provider: "GOOGLE", clientId: "client", clientSecret: "secret", tenantId: null, domain: "acme.com", redirectUri: "http://localhost/cb" };
const claims = { iss: "https://accounts.google.com", aud: "client", exp: 2_000_000_000, nonce: "n", sub: "1", email: "A@acme.com", email_verified: true, hd: "acme.com" };
const token = (extra: object = {}) => `x.${Buffer.from(JSON.stringify({ ...claims, ...extra })).toString("base64url")}.y`;

describe("organization SSO ID token", () => {
  it("accepts a valid Workspace token", () => {
    expect(readIdToken(token(), config, "n", 0).email).toBe("a@acme.com");
  });

  it.each([
    ["another issuer", { iss: "https://evil.example" }],
    ["another app", { aud: "other" }],
    ["expired", { exp: 0 }],
    ["wrong nonce", { nonce: "other" }],
    ["another domain", { email: "a@evil.com" }],
    ["a personal account", { hd: undefined }],
  ])("rejects %s", (_name, extra) => {
    expect(() => readIdToken(token(extra), config, "n", 1)).toThrow();
  });

  it("rejects another Microsoft tenant", () => {
    const entra: OidcConfig = { ...config, provider: "ENTRA", tenantId: "mine" };
    expect(() => readIdToken(token({ iss: "https://login.microsoftonline.com/mine/v2.0", tid: "other" }), entra, "n", 0)).toThrow();
  });
});

describe("SCIM requests", () => {
  it("reads Entra's deactivation patch", () => {
    expect(readPatch({ Operations: [{ op: "Replace", path: "active", value: "False" }] })).toEqual({ active: false });
  });

  it("reads only the supported filter", () => {
    expect(readFilter('userName eq "A@acme.com"')).toEqual({ userName: "a@acme.com" });
    expect(readFilter('displayName co "a"')).toBeNull();
  });
});
