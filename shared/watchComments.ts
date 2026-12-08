export const WATCH_COMMENTS_MODES = ["disabled", "scroll", "auto"] as const;

export type WatchCommentsMode = (typeof WATCH_COMMENTS_MODES)[number];
export type WatchCommentsSetting = WatchCommentsMode | "0" | "1";

/**
 * Reads both the current enum and the legacy boolean values. Existing profiles
 * that enabled comments with `1` keep the historical scroll-to-load behavior.
 */
export function normalizeWatchCommentsMode(value: unknown): WatchCommentsMode {
  if (value === "1" || value === "scroll") return "scroll";
  if (value === "auto") return "auto";
  return "disabled";
}

export function isWatchCommentsSetting(value: unknown): value is WatchCommentsSetting {
  return value === "0" || value === "1" || (typeof value === "string" && (WATCH_COMMENTS_MODES as readonly string[]).includes(value));
}

/** Comments fetched in one request, counting replies. A profile picks its first load from these. */
export const WATCH_COMMENTS_LIMITS = [50, 100, 200, 500, 1000] as const;
export const DEFAULT_WATCH_COMMENTS_LIMIT = 100;
export const MAX_WATCH_COMMENTS_LIMIT = 1000;

/** Any whole number from 1 up to the maximum; anything else falls back to the default. */
export function normalizeWatchCommentsLimit(value: unknown): number {
  const limit = Number(value);
  return Number.isInteger(limit) && limit >= 1 && limit <= MAX_WATCH_COMMENTS_LIMIT ? limit : DEFAULT_WATCH_COMMENTS_LIMIT;
}

export function isWatchCommentsLimitSetting(value: unknown): boolean {
  return (WATCH_COMMENTS_LIMITS as readonly number[]).includes(Number(value)) && String(Number(value)) === String(value);
}

/**
 * The limit for "Load more". yt-dlp cannot continue from where it stopped, so each step
 * fetches again; doubling keeps the number of refetches small up to the maximum.
 */
export function nextWatchCommentsLimit(current: number): number {
  return Math.min(MAX_WATCH_COMMENTS_LIMIT, current * 2);
}
