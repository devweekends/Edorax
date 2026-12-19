import { z } from "zod";

// Hosted shell labs (routes/v1/shell-labs.ts). The lab and its checks come from this server's own
// database, never from the browser: the page only names the steps to check.

/** POST /shell-labs/hosted/sessions/:id/check */
export const hostedCheckBody = z.object({
  stepIds: z.array(z.string().min(1).max(80)).min(1, "Name a step to check.").max(50),
  /** False skips the lab's listed mistakes for failing steps (the page's quiet live check). */
  mistakes: z.boolean().default(true),
});
export type HostedCheckBody = z.infer<typeof hostedCheckBody>;

/** A terminal dimension, clamped into a sensible range. Left out, the lab machines pick one. */
const size = (low: number, high: number) =>
  z
    .number()
    .int()
    .optional()
    .transform((value) => (value === undefined ? undefined : Math.min(high, Math.max(low, value))));

/** POST /shell-labs/hosted/sessions/:id/terminal */
export const hostedTerminalBody = z.object({
  cols: size(20, 400),
  rows: size(5, 200),
});
export type HostedTerminalBody = z.infer<typeof hostedTerminalBody>;

// Shell labs that run in the learner's own Codespace (services/shell-labs-codespaces.ts).

/** POST /shell-labs/codespaces/authorize: the same 43-character verifier challenge the desktop app uses. */
export const codespaceAuthorizeBody = z.object({
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "That is not a valid challenge."),
  lab: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80),
});
export type CodespaceAuthorizeBody = z.infer<typeof codespaceAuthorizeBody>;

/** POST /shell-labs/codespaces/exchange */
export const codespaceExchangeBody = z.object({
  code: z.string().min(20).max(100),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export type CodespaceExchangeBody = z.infer<typeof codespaceExchangeBody>;

/** POST /shell-labs/codespaces/report */
export const codespaceReportBody = z.object({
  steps: z.array(z.string().min(1).max(80)).max(100),
});
export type CodespaceReportBody = z.infer<typeof codespaceReportBody>;
