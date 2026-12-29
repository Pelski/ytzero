import type { TranslationKey } from "./i18n";

/** Matches the web feed (`ui/src/pages/feedDayGroups.ts`): a week of labelled days, then Earlier. */
const LABELLED_DAYS = 7;
const weekdays = [
  "feedDayWeekday0", "feedDayWeekday1", "feedDayWeekday2", "feedDayWeekday3",
  "feedDayWeekday4", "feedDayWeekday5", "feedDayWeekday6",
] as const satisfies TranslationKey[];

export type FeedDayLabel = "feedDayToday" | "feedDayYesterday" | "feedDayBeforeYesterday" | (typeof weekdays)[number] | "feedDayEarlier";
export type FeedDaySection = { label: FeedDayLabel; count: number };

/** SQLite timestamps are UTC but omit the time zone suffix. */
function timestamp(value: string): Date {
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return new Date(`${text}T12:00:00Z`);
  const normalized = text.replace(" ", "T");
  return new Date(/[zZ]|[+-]\d\d(?::?\d\d)?$/.test(normalized) ? normalized : `${normalized}Z`);
}

function dayNumber(formatter: Intl.DateTimeFormat, date: Date): number {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of formatter.formatToParts(date)) parts[part.type] = part.value;
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86_400_000;
}

function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  const options = { year: "numeric", month: "2-digit", day: "2-digit" } as const;
  try { return new Intl.DateTimeFormat("en-US", { ...options, timeZone }); }
  catch { return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }); }
}

/** Splits an already ordered feed into consecutive days without reordering it. */
export function feedDaySections<T>(items: readonly T[], dateOf: (item: T) => string | null | undefined, now: Date, timeZone: string): FeedDaySection[] {
  const formatter = dayFormatter(timeZone);
  const today = dayNumber(formatter, now);
  const sections: FeedDaySection[] = [];
  for (const item of items) {
    const value = dateOf(item);
    const current = sections.at(-1);
    const date = value ? timestamp(value) : null;
    if (!date || Number.isNaN(date.getTime())) {
      // An undated video belongs to the group it appears in.
      if (current) current.count += 1;
      else sections.push({ label: "feedDayEarlier", count: 1 });
      continue;
    }
    const day = dayNumber(formatter, date);
    const daysAgo = Math.max(0, today - day);
    const label = daysAgo >= LABELLED_DAYS ? "feedDayEarlier" : daysAgo === 0 ? "feedDayToday" : daysAgo === 1 ? "feedDayYesterday"
      : daysAgo === 2 ? "feedDayBeforeYesterday" : weekdays[new Date(day * 86_400_000).getUTCDay()]!;
    if (current?.label === label) current.count += 1;
    else sections.push({ label, count: 1 });
  }
  return sections;
}
