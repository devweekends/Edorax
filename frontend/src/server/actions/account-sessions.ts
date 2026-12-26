"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { serverApiFetch } from "@/lib/api-server";

export type SessionActionResult = { ok: boolean; message: string };

function revalidateSettings() {
  revalidatePath("/settings/profile");
  revalidatePath("/workspace/settings/profile");
  revalidatePath("/admin/settings/profile");
}

async function revoke(path: string, message: string): Promise<SessionActionResult> {
  try {
    await serverApiFetch<void>(path, { method: "DELETE" });
    revalidateSettings();
    return { ok: true, message };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Something went wrong." };
  }
}

export async function revokeSessionAction(sessionId: string) {
  return revoke(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, "Device signed out.");
}

export async function revokeOtherSessionsAction() {
  return revoke("/api/v1/auth/sessions", "All other devices signed out.");
}

export async function removeDeviceAction(deviceId: string) {
  return revoke(`/api/v1/auth/devices/${encodeURIComponent(deviceId)}`, "Device removed.");
}

export async function trustDeviceAction(input: { password?: string; code?: string }): Promise<SessionActionResult> {
  try {
    const { deviceToken } = await serverApiFetch<{ deviceToken: string }>("/api/v1/auth/devices", {
      method: "POST",
      json: input,
    });
    (await cookies()).set("edorax_device", deviceToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 365 * 24 * 60 * 60,
    });
    revalidateSettings();
    return { ok: true, message: "This device is now trusted." };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Something went wrong." };
  }
}
