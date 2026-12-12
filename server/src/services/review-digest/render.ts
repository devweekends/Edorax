import type { ReviewDigestFrequency } from "../../shared/api/review-digest.js";
import { renderEmailTemplate } from "../email/render.js";
import { appBaseUrl } from "../email/send.js";
import { signReviewDigestToken } from "./tokens.js";
import type { DigestCandidate } from "./types.js";

const BODY_TRUNCATE_LIMIT = 320;

const KIND_BADGE: Record<DigestCandidate["kind"], string> = {
  highlight: "Highlight",
  learning_log: "Learning log",
  open_question: "Open question · Approved",
  heading_note: "Section note",
  code: "Code solution",
};

const FREQUENCY_COPY: Record<ReviewDigestFrequency, string> = {
  OFF: "Sent as a preview from your notes",
  WEEKLY: "Sent weekly on Sundays",
  THREE_PER_WEEK: "Sent Mon, Wed & Fri",
  DAILY: "Sent daily",
};

function truncateText(text: string, limit = BODY_TRUNCATE_LIMIT): string {
  const clean = text.trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit - 1).trimEnd()}…`;
}

function formatHour(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h >= 12 ? "PM" : "AM";
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve}:00 ${suffix}`;
}

function actionUrl(base: string, token: string): string {
  return `${base}/api/v1/public/review-digest/action?token=${encodeURIComponent(token)}`;
}

function chapterUrl(base: string, candidate: DigestCandidate): string {
  const hash = candidate.headingId ? `#${encodeURIComponent(candidate.headingId)}` : "";
  return `${base}/courses/${encodeURIComponent(candidate.courseSlug)}/${encodeURIComponent(candidate.chapterSlug)}${hash}`;
}

export async function renderReviewDigestEmail(input: {
  userId: string;
  recipientName: string;
  items: readonly DigestCandidate[];
  frequency: ReviewDigestFrequency;
  sendHourLocal: number;
  now?: Date;
}): Promise<{
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
}> {
  const base = appBaseUrl().replace(/\/$/, "");
  const nowMs = (input.now ?? new Date()).getTime();
  const highlightsUrl = `${base}/highlights`;
  const settingsUrl = `${base}/settings/profile#review-emails`;
  const unsubscribeToken = signReviewDigestToken({ uid: input.userId, act: "unsubscribe" }, nowMs);
  const unsubscribeUrl = actionUrl(base, unsubscribeToken);

  const renderedItems = input.items.map((item) => {
    const body = item.kind === "code" ? item.body.trim() : truncateText(item.body);
    const breadcrumb = `${item.courseTitle} › ${item.chapterTitle}`;
    return {
      kind: item.kind,
      badge: KIND_BADGE[item.kind],
      breadcrumb,
      prompt: item.prompt ? truncateText(item.prompt, 180) : null,
      body,
      note: item.note ? truncateText(item.note, 260) : null,
      feedback: item.feedback ? truncateText(item.feedback, 220) : null,
      openUrl: chapterUrl(base, item),
      soonerUrl: actionUrl(base, signReviewDigestToken({ uid: input.userId, act: "sooner", key: item.itemKey }, nowMs)),
      discardUrl: actionUrl(base, signReviewDigestToken({ uid: input.userId, act: "discard", key: item.itemKey }, nowMs)),
    };
  });

  const noun = renderedItems.length === 1 ? "note" : "notes";
  const subject = `Your Edorax Review: ${renderedItems.length} ${noun} to remember`;
  const cadenceNote =
    input.frequency === "OFF"
      ? FREQUENCY_COPY.OFF
      : `${FREQUENCY_COPY[input.frequency]} at ${formatHour(input.sendHourLocal)}`;

  const html = await renderEmailTemplate("review-digest", {
    name: input.recipientName,
    items: renderedItems,
    highlightsUrl,
    settingsUrl,
    unsubscribeUrl,
    cadenceNote,
  });

  const textLines: string[] = [
    subject,
    "",
    `Hi ${input.recipientName},`,
    `Here ${renderedItems.length === 1 ? "is" : "are"} ${renderedItems.length} ${noun} from your courses to keep fresh today:`,
    "",
  ];
  renderedItems.forEach((item, index) => {
    textLines.push(`${index + 1}) ${item.badge.toUpperCase()} · ${item.breadcrumb}`);
    if (item.prompt) textLines.push(`Prompt: ${item.prompt}`);
    textLines.push(item.body);
    if (item.note) textLines.push(`Your note: ${item.note}`);
    if (item.feedback) textLines.push(`Mentor feedback: ${item.feedback}`);
    textLines.push(`Open in chapter: ${item.openUrl}`);
    textLines.push(`Remind sooner: ${item.soonerUrl}`);
    textLines.push(`Don't resurface: ${item.discardUrl}`);
    textLines.push("");
  });
  textLines.push(`Open all notes in Edorax: ${highlightsUrl}`);
  textLines.push(`Notification settings: ${settingsUrl}`);
  textLines.push(`Unsubscribe: ${unsubscribeUrl}`);

  return {
    subject,
    html,
    text: textLines.join("\n"),
    headers: {
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
