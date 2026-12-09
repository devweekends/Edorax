import type { ReactNode } from "react";
import type { BuilderStatus } from "@/shared/ai-builder/api";
import { requireTeachSurface } from "@/server/auth/guards";
import { serverApiFetch } from "@/lib/api-server";
import { BuilderStatusProvider } from "@/components/teach/ai-builder/ai-builder";

export const metadata = { title: "AI course builder" };

export default async function AiBuilderLayout({ children }: { children: ReactNode }) {
  await requireTeachSurface();
  const status = await serverApiFetch<BuilderStatus>("/api/v1/teach/ai-builder/status");

  return (
    <div className="mx-auto max-w-5xl pb-24">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">AI course builder</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Describe what you want to teach. We draft the course, you review it, and nothing is added to your courses until you approve.
      </p>
      {status.enabled ? (
        <BuilderStatusProvider status={status}>
          <div className="mt-6 space-y-4">
            {(status.demo || status.scope?.kind === "organization") && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {status.scope?.kind === "organization" && (
                  <span className="rounded-full border px-2.5 py-1">Building for <span className="font-medium text-foreground">{status.scope.name}</span></span>
                )}
                {status.demo && (
                  <span className="rounded-full border border-primary px-2.5 py-1 font-medium text-primary">Demo mode: free sample answers, every course is the same small Git course</span>
                )}
              </div>
            )}
            {children}
          </div>
        </BuilderStatusProvider>
      ) : (
        <p role="status" className="mt-8 rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          The AI course builder is not switched on for this server.
        </p>
      )}
    </div>
  );
}
