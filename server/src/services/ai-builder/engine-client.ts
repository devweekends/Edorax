import { Readable } from "node:stream";
import { env } from "../../config/env.js";
import { logger } from "../../utils/logger.js";
import { AppError } from "../../utils/errors.js";
import type { BuilderScope } from "../../shared/ai-builder/api.js";

/**
 * The only door from the platform to the course engine. The engine trusts the platform: it checks
 * one shared token and scopes every run, source and knowledge base to the org id sent here. So the
 * caller must decide that id from the signed-in user (see scope.ts), never from the request.
 */

export const aiBuilderConfigured = () => Boolean(env.ENGINE_URL);

type EngineOptions = {
  json?: unknown;
  /** A request stream (for multipart uploads) sent as the body without reading it into memory. */
  stream?: { body: Readable; contentType: string; contentLength?: number };
  /** Return the response bytes instead of parsing JSON (the course ZIP). */
  raw?: boolean;
  timeoutMs?: number;
};

const REASON_CODES: Record<number, string> = {
  400: "AI_BUILDER_BAD_REQUEST",
  404: "AI_BUILDER_NOT_FOUND",
  409: "AI_BUILDER_CONFLICT",
  413: "AI_BUILDER_TOO_LARGE",
  422: "AI_BUILDER_SOURCE_REFUSED",
  429: "AI_BUILDER_LIMIT",
  503: "AI_BUILDER_NOT_READY",
};

function engineUrl(path: string): string {
  if (!env.ENGINE_URL) throw new AppError("The AI course builder is not set up on this server.", 503, "AI_BUILDER_NOT_CONFIGURED");
  return `${env.ENGINE_URL.replace(/\/+$/, "")}${path}`;
}

export async function engineRequest<T = unknown>(scope: BuilderScope, method: string, path: string, options: EngineOptions = {}): Promise<T> {
  const url = engineUrl(path);
  const headers: Record<string, string> = { "x-org-id": scope.id };
  if (env.ENGINE_API_TOKEN) headers.authorization = `Bearer ${env.ENGINE_API_TOKEN}`;
  let body: RequestInit["body"] | undefined;
  const init: RequestInit & { duplex?: "half" } = { method };
  if (options.stream) {
    headers["content-type"] = options.stream.contentType;
    if (options.stream.contentLength !== undefined) headers["content-length"] = String(options.stream.contentLength);
    body = Readable.toWeb(options.stream.body) as unknown as RequestInit["body"];
    init.duplex = "half";
  } else if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  }
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers, body, signal: AbortSignal.timeout(options.timeoutMs ?? 30_000) });
  } catch (error) {
    logger.warn({ err: error, path }, "[ai-builder] the course engine did not answer");
    throw new AppError("The course engine is not reachable right now. Try again in a moment.", 502, "AI_BUILDER_UNAVAILABLE");
  }
  if (!response.ok) {
    let message = "";
    try {
      message = String(((await response.json()) as { error?: unknown }).error ?? "");
    } catch {
      /* the engine sent no JSON */
    }
    const code = REASON_CODES[response.status];
    if (code && message) throw new AppError(message, response.status, code);
    logger.error({ status: response.status, path, message }, "[ai-builder] the course engine failed");
    throw new AppError("The course engine could not do that. Try again, or ask an admin.", 502, "AI_BUILDER_UNAVAILABLE");
  }
  if (options.raw) return Buffer.from(await response.arrayBuffer()) as unknown as T;
  return (await response.json()) as T;
}

/** Whether the engine says its answers are canned (a demo engine). Never throws: a down engine is "not demo". */
export async function engineIsDemo(scope: BuilderScope): Promise<boolean> {
  try {
    const health = await engineRequest<{ demo?: boolean }>(scope, "GET", "/healthz", { timeoutMs: 4_000 });
    return health.demo === true;
  } catch {
    return false;
  }
}
