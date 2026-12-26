import type { AiQualityOverview } from "@/shared/api/ai-quality";

// Small formatting helpers for the AI answer quality admin pages. A missing measurement is always written
// out ("No data"), never shown as 0, so an empty dashboard cannot be mistaken for a perfect one.

export const NO_DATA = "No data";

export function fmtPct(value: number | null | undefined): string {
  return value == null ? NO_DATA : `${value}%`;
}

export function fmtNum(value: number | null | undefined, digits = 0): string {
  return value == null ? NO_DATA : value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

export function fmtMs(value: number | null | undefined): string {
  if (value == null) return NO_DATA;
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`;
}

export function fmtScore(value: number | null | undefined): string {
  return value == null ? "n/a" : `${value.toFixed(1)} / 5`;
}

/** Query string for the admin API and for links between the pages; empty values are left out. */
export function qs(values: Record<string, string | number | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && String(value).trim() !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export type Day = AiQualityOverview["daily"][number];

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
