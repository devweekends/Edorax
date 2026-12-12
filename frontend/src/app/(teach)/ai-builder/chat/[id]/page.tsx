import { notFound, redirect } from "next/navigation";
import type { BuilderIntake } from "@/shared/ai-builder/api";
import { ApiError } from "@/lib/api-client";
import { serverApiFetch } from "@/lib/api-server";
import { BuilderChat } from "@/components/teach/ai-builder/ai-builder";

export const metadata = { title: "Course chat | AI course builder" };

export default async function BuilderChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let intake: BuilderIntake;
  try {
    intake = await serverApiFetch<BuilderIntake>(`/api/v1/teach/ai-builder/intake/${encodeURIComponent(id)}`);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 400 || error.status === 404)) notFound();
    throw error;
  }
  // A chat that already became a build goes straight to the build.
  if (intake.runId) redirect(`/ai-builder/runs/${intake.runId}`);
  return <BuilderChat initial={intake} />;
}
