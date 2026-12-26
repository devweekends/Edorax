import { z } from "zod";

export const ssoConnectionBody = z
  .object({
    provider: z.enum(["GOOGLE", "ENTRA"]),
    clientId: z.string().trim().min(1).max(200),
    /** Left out when editing to keep the saved secret. */
    clientSecret: z.string().trim().min(1).max(500).optional(),
    tenantId: z.string().trim().uuid().optional(),
    domain: z.string().trim().toLowerCase().max(253).regex(/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/, "Enter a valid domain"),
    defaultRole: z.enum(["LEARNER", "MENTOR"]).default("LEARNER"),
    roleMappings: z.record(z.string().min(1).max(200), z.enum(["ADMIN", "MENTOR", "LEARNER"])).default({}),
  })
  .refine((body) => body.provider !== "ENTRA" || body.tenantId, { path: ["tenantId"], message: "Microsoft Entra ID needs the tenant ID" });

export const ssoEnabledBody = z.object({ enabled: z.boolean() });
export const ssoRequiredBody = z.object({ required: z.boolean() });

export const ssoStartQuery = z.object({ email: z.string().trim().toLowerCase().email(), redirectTo: z.string().max(2000).optional() });

export type SsoConnectionBody = z.infer<typeof ssoConnectionBody>;
