import { prisma } from "../../db/prisma.js";
import { appBaseUrl } from "../email/send.js";
import { escapeHtml } from "../email/format.js";
import { notify } from "../notifications/service.js";

async function send(input: { type: "approval.requested" | "approval.decided"; userIds: string[]; dedupeKey: string; title: string; body: string; path: string }) {
  if (!input.userIds.length) return;
  const link = `${appBaseUrl()}${input.path}`;
  await notify({
    type: input.type,
    recipients: input.userIds.map((userId) => ({ userId })),
    dedupeKey: input.dedupeKey,
    title: input.title,
    body: input.body,
    url: input.path,
    email: ({ name }) => ({
      subject: input.title,
      html: `<p>Hi ${escapeHtml(name ?? "there")},</p><p>${escapeHtml(input.body)}</p><p><a href="${link}">Open the organization</a></p>`,
      text: `${input.body}\n\n${link}`,
    }),
  });
}

/** Every assigned approver who can act on the request. */
export async function notifyApprovalRequested(requestId: string): Promise<void> {
  const request = await prisma.approvalRequest.findUnique({ where: { id: requestId } });
  if (!request) return;
  const targetId = (request.payload as { userId?: string }).userId;
  const approvers = await prisma.organizationMember.findMany({
    where: { organizationId: request.organizationId, role: "ADMIN", userId: { in: request.approverIds } },
    select: { userId: true },
  });
  await send({
    type: "approval.requested",
    userIds: approvers.map((row) => row.userId).filter((id) => id !== request.requestedById && id !== targetId),
    dedupeKey: `approval-requested:${requestId}`,
    title: "Approval needed",
    body: request.summary,
    path: `/organizations/${request.organizationId}?tab=approvals`,
  });
}

/** The requester hears the final result. */
export async function notifyApprovalDecided(requestId: string): Promise<void> {
  const request = await prisma.approvalRequest.findUnique({ where: { id: requestId } });
  if (!request) return;
  const titles: Partial<Record<typeof request.status, string>> = {
    EXECUTED: "Your request was approved and applied",
    REJECTED: "Your request was rejected",
    FAILED: "Your approved request could not be applied",
  };
  const title = titles[request.status];
  if (!title) return;
  await send({
    type: "approval.decided",
    userIds: [request.requestedById],
    dedupeKey: `approval-decided:${requestId}`,
    title,
    body: request.failureReason ? `${request.summary}. ${request.failureReason}` : request.summary,
    path: `/organizations/${request.organizationId}?tab=approvals`,
  });
}
