import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/guards";
import { CodespaceConnect } from "@/components/shell-labs/codespace-connect";

export const metadata: Metadata = { title: "Connect your Codespace", robots: { index: false, follow: false } };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// The lab helper in your Codespace sends you here (lab connect). Signed in, you press Connect and
// copy a one-time code back into the Codespace. The code works once, for two minutes.
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const challenge = typeof params.challenge === "string" ? params.challenge : "";
  const lab = typeof params.lab === "string" ? params.lab : "";
  const user = await getSessionUser();
  if (!user) {
    const back = `/labs/codespaces/connect?${new URLSearchParams({ challenge, lab })}`;
    redirect(`/login?redirectTo=${encodeURIComponent(back)}`);
  }
  return <CodespaceConnect challenge={challenge} lab={lab} />;
}
