// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
export const REVIEW_DIGEST_FREQUENCIES = ["OFF", "WEEKLY", "THREE_PER_WEEK", "DAILY"] as const;
export type ReviewDigestFrequency = (typeof REVIEW_DIGEST_FREQUENCIES)[number];

export const REVIEW_DIGEST_ITEM_COUNTS = [3, 5, 10] as const;
export type ReviewDigestItemCount = (typeof REVIEW_DIGEST_ITEM_COUNTS)[number];

export type ReviewDigestSettings = {
  frequency: ReviewDigestFrequency;
  itemsPerEmail: ReviewDigestItemCount;
  sendHourLocal: number;
  includeCode: boolean;
  timezone: string;
  lastSentAt: string | null;
  pausedAt: string | null;
  eligibleCount: number;
};

export type ReviewDigestSettingsUpdate = {
  frequency?: ReviewDigestFrequency;
  itemsPerEmail?: ReviewDigestItemCount;
  sendHourLocal?: number;
  includeCode?: boolean;
  resume?: boolean;
};

export type ReviewDigestSendNowResult = {
  sent: boolean;
  itemCount: number;
  id?: string;
};
