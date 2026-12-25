import type { Role } from "../../generated/prisma/index.js";
import { isMentorOfCourse } from "../auth/access-rules.js";

export function canAccessHelpThread(
  user: { id: string; role: Role },
  thread: { menteeId: string },
  course: { mentorId: string; organizationId?: string | null }
): boolean {
  if (thread.menteeId === user.id) return true;
  return isMentorOfCourse(user.id, user.role, course);
}

export function canReplyToHelpThread(
  user: { id: string; role: Role },
  thread: { menteeId: string; status: "OPEN" | "RESOLVED" },
  course: { mentorId: string; organizationId?: string | null }
): boolean {
  // The learner can always write back: a reply on a resolved thread opens it again, so
  // "it is still broken" lands in the same conversation instead of a new one.
  if (thread.menteeId === user.id) return true;
  if (thread.status !== "OPEN") return false;
  return isMentorOfCourse(user.id, user.role, course);
}

export function canResolveHelpThread(
  user: { id: string; role: Role },
  course: { mentorId: string; organizationId?: string | null }
): boolean {
  return isMentorOfCourse(user.id, user.role, course);
}
