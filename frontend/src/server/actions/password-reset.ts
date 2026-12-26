"use server";

import { serverApiFetch } from "@/lib/api-server";

export type PasswordResetState = { done: boolean; error: string | null };

async function post(path: string, json: unknown): Promise<PasswordResetState> {
  try {
    await serverApiFetch<unknown>(path, { method: "POST", json, token: null });
    return { done: true, error: null };
  } catch (error) {
    return { done: false, error: error instanceof Error ? error.message : "Something went wrong." };
  }
}

export async function requestPasswordResetAction(_prev: PasswordResetState, formData: FormData) {
  return post("/api/v1/auth/password-reset", { email: String(formData.get("email") ?? "") });
}

export async function confirmPasswordResetAction(_prev: PasswordResetState, formData: FormData) {
  const newPassword = String(formData.get("newPassword") ?? "");
  if (newPassword !== String(formData.get("confirmPassword") ?? "")) {
    return { done: false, error: "Passwords do not match." };
  }
  return post("/api/v1/auth/password-reset/confirm", { token: String(formData.get("token") ?? ""), newPassword });
}
