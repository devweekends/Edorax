import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { z } from "zod";
import { env, isProduction } from "../../../config/env.js";
import { logger } from "../../../utils/logger.js";

const rawTokenSecret = env.REALTIME_TOKEN_SECRET ?? env.INTEGRITY_MEDIA_SECRET ?? randomBytes(32).toString("hex");
if (!env.REALTIME_TOKEN_SECRET && !env.INTEGRITY_MEDIA_SECRET && isProduction) {
  logger.warn(
    "[chapter-qa] REALTIME_TOKEN_SECRET not set; sealed quiz/teach-back tokens only verify on the API process that issued them"
  );
}

/** Derives a domain-separated 256-bit AES key from the process secret. */
export function deriveSealKey(purposeLabel: string): Buffer {
  return createHash("sha256").update(purposeLabel).update(rawTokenSecret).digest();
}

/** Encrypts a JSON payload with AES-256-GCM and AAD for stateless server verification. */
export function sealJsonToken<T>(payload: T, key: Buffer, aad: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

/** Decrypts and validates a sealed token against its Zod schema and `exp` timestamp. */
export function unsealJsonToken<T extends { exp: number }>(
  token: string,
  key: Buffer,
  aad: Buffer,
  schema: z.ZodType<T>,
  now = Date.now()
): T | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [ivPart, tagPart, dataPart] = parts;
  if (!ivPart || !tagPart || !dataPart) return null;

  try {
    const iv = Buffer.from(ivPart, "base64url");
    const tag = Buffer.from(tagPart, "base64url");
    const ciphertext = Buffer.from(dataPart, "base64url");
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;

    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    const parsed = schema.safeParse(JSON.parse(plaintext));
    if (!parsed.success || parsed.data.exp <= now) return null;
    return parsed.data;
  } catch {
    return null;
  }
}
