import { Run } from "@/components/teach/ai-builder/ai-builder";

export const metadata = { title: "Build | AI course builder" };

export default async function BuilderRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Run runId={id} />;
}
