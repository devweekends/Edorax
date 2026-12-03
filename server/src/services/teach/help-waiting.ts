// One rule for "this learner thread is waiting on the mentor", shared by the
// Learners page and My courses so their counts match the question inbox.
// Course scores live on the Feedback page, and a thread the mentor answered
// last is waiting on the learner, so neither counts.

/** Select this on an open help thread so `isWaitingOnMentor` can read it. */
export const WAITING_ON_MENTOR_SELECT = {
  kind: true,
  menteeId: true,
  messages: { orderBy: { createdAt: "desc" }, take: 1, select: { authorId: true } },
} as const;

type ThreadForWaiting = {
  kind: string;
  menteeId: string;
  messages: Array<{ authorId: string | null }>;
};

export function isWaitingOnMentor(thread: ThreadForWaiting): boolean {
  if (thread.kind === "COURSE_RATING") return false;
  return thread.messages[0]?.authorId === thread.menteeId;
}
