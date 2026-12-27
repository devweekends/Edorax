import { prisma } from "../../db/prisma.js";
import type { SessionUser } from "../../types/auth.js";
import { BadRequestError, NotFoundError } from "../../utils/errors.js";
import { canAccessHelpThread } from "./access.js";
import { hasOrganizationLearnerAccess } from "../teach/access.js";

// Screenshots on help messages and lesson feedback. The browser shrinks each image before
// it uploads, so the cap is generous. The bytes live in the database, which means this works
// without any bucket being set up.
export const MAX_HELP_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_HELP_ATTACHMENTS_PER_MESSAGE = 4;

function imageType(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) return "image/gif";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export function helpAttachmentUrl(id: string): string {
  return `/api/v1/help/attachments/${id}`;
}

/** Stores one image and returns its id, ready to be attached to the next message. */
export async function uploadHelpAttachment(
  user: SessionUser,
  bytes: Buffer,
): Promise<{ id: string; url: string; contentType: string }> {
  if (!bytes.length || bytes.length > MAX_HELP_ATTACHMENT_BYTES) {
    throw new BadRequestError("Choose an image smaller than 5 MB.", "INVALID_IMAGE_SIZE");
  }
  const contentType = imageType(bytes);
  if (!contentType) throw new BadRequestError("Use a PNG, JPEG, WebP or GIF image.", "UNSUPPORTED_IMAGE");
  const row = await prisma.helpAttachment.create({
    data: { uploaderId: user.id, contentType, bytes: new Uint8Array(bytes) },
    select: { id: true },
  });
  return { id: row.id, url: helpAttachmentUrl(row.id), contentType };
}

/**
 * Checks that every id is an unsent screenshot this user uploaded, so nobody can attach
 * someone else's image to their message. Returns the ids without duplicates.
 */
export async function assertAttachable(user: SessionUser, ids: string[] | undefined): Promise<string[]> {
  const unique = [...new Set(ids ?? [])];
  if (unique.length === 0) return [];
  if (unique.length > MAX_HELP_ATTACHMENTS_PER_MESSAGE) {
    throw new BadRequestError(`You can attach up to ${MAX_HELP_ATTACHMENTS_PER_MESSAGE} screenshots.`, "TOO_MANY_ATTACHMENTS");
  }
  const found = await prisma.helpAttachment.count({
    where: { id: { in: unique }, uploaderId: user.id, messageId: null },
  });
  if (found !== unique.length) {
    throw new BadRequestError("One of the screenshots could not be attached. Add it again.", "ATTACHMENT_NOT_FOUND");
  }
  return unique;
}

/** The image bytes, for the uploader (before sending) or anyone in the conversation (after). */
export async function readHelpAttachment(
  user: SessionUser,
  id: string,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const row = await prisma.helpAttachment.findUnique({
    where: { id },
    select: {
      uploaderId: true,
      contentType: true,
      bytes: true,
      message: {
        select: {
          thread: { select: { menteeId: true, courseId: true, course: { select: { mentorId: true, organizationId: true } } } },
        },
      },
    },
  });
  if (!row) throw new NotFoundError("Image not found");
  const thread = row.message?.thread;
  const direct = thread
    ? canAccessHelpThread(user, { menteeId: thread.menteeId }, thread.course)
    : row.uploaderId === user.id;
  const allowed =
    direct ||
    (thread && thread.menteeId !== user.id
      ? await hasOrganizationLearnerAccess(user.id, thread.courseId, thread.menteeId)
      : false);
  // The same answer for "missing" and "not yours", so ids cannot be probed.
  if (!allowed) throw new NotFoundError("Image not found");
  return { bytes: row.bytes, contentType: row.contentType };
}
