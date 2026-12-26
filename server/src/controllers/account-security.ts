import type { Request, Response } from "express";
import * as mfa from "../services/auth/account-mfa.js";
import * as sessions from "../services/auth/session.js";
import * as devices from "../services/auth/devices.js";
import * as reset from "../services/auth/password-reset.js";
import type { MfaCodeBody } from "../validations/auth.js";
import { created, noContent, ok } from "../utils/responses.js";

export async function listSessions(req: Request, res: Response) {
  ok(res, await sessions.listSessions(req.user!.id, req.user!.loginSessionId!));
}

export async function revokeSession(req: Request, res: Response) {
  await sessions.revokeSession(req.user!.id, String(req.params.id), req.user!.loginSessionId!);
  noContent(res);
}

export async function revokeOtherSessions(req: Request, res: Response) {
  await sessions.revokeOtherSessions(req.user!.id, req.user!.loginSessionId!);
  noContent(res);
}

export async function listDevices(req: Request, res: Response) {
  ok(res, await devices.listDevices(req.user!.id));
}

export async function trustDevice(req: Request, res: Response) {
  const { password, code } = req.body as { password?: string; code?: string };
  const deviceToken =
    (req.cookies as Record<string, string | undefined> | undefined)?.[devices.DEVICE_COOKIE] ?? req.get(devices.DEVICE_HEADER);
  ok(res, await devices.trustDevice(req.user!.id, req.user!.loginSessionId!, { password, code, deviceToken }));
}

export async function removeDevice(req: Request, res: Response) {
  await devices.removeDevice(req.user!.id, String(req.params.id), req.user!.loginSessionId!);
  noContent(res);
}

export async function requestPasswordReset(req: Request, res: Response) {
  await reset.requestPasswordReset((req.body as { email: string }).email);
  ok(res, { requested: true });
}

export async function confirmPasswordReset(req: Request, res: Response) {
  const { token, newPassword } = req.body as { token: string; newPassword: string };
  await reset.resetPassword(token, newPassword);
  noContent(res);
}

export async function getMfaStatus(req: Request, res: Response) {
  ok(res, await mfa.getAccountMfaStatus(req.user!.id));
}

export async function beginMfaEnrollment(req: Request, res: Response) {
  created(res, await mfa.beginAccountTotpEnrollment(req.user!.id, req.user!.email));
}

export async function activateMfa(req: Request, res: Response) {
  ok(res, await mfa.activateAccountTotp(req.user!.id, (req.body as MfaCodeBody).code));
}

export async function regenerateMfaRecoveryCodes(req: Request, res: Response) {
  ok(res, await mfa.regenerateAccountRecoveryCodes(req.user!.id, (req.body as MfaCodeBody).code));
}

export async function disableMfa(req: Request, res: Response) {
  await mfa.disableAccountTotp(req.user!.id, (req.body as MfaCodeBody).code);
  noContent(res);
}
