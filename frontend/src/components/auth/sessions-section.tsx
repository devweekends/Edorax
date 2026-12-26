import { serverApiFetch } from "@/lib/api-server";
import { SessionsCard, type AccountSession, type TrustedDeviceInfo } from "@/components/auth/sessions-card";

/** Loads the signed-in user's sessions and trusted devices for a settings page. */
export async function SessionsSection({ mfaEnabled }: { mfaEnabled: boolean }) {
  const [sessions, devices] = await Promise.all([
    serverApiFetch<AccountSession[]>("/api/v1/auth/sessions"),
    serverApiFetch<TrustedDeviceInfo[]>("/api/v1/auth/devices"),
  ]);
  return <SessionsCard sessions={sessions} devices={devices} mfaEnabled={mfaEnabled} />;
}
