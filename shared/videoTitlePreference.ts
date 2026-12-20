/**
 * Which title a profile sees for videos: the one YouTube localised into the
 * profile language (2026.12.1 behaviour), or the title the creator uploaded.
 */
export const VIDEO_TITLE_PREFERENCES = ["translated", "original"] as const;

export type VideoTitlePreference = (typeof VIDEO_TITLE_PREFERENCES)[number];

export function isVideoTitlePreference(value: unknown): value is VideoTitlePreference {
  return typeof value === "string" && (VIDEO_TITLE_PREFERENCES as readonly string[]).includes(value);
}

/** Unknown/missing values keep the translated-title behaviour. */
export function normalizeVideoTitlePreference(value: unknown): VideoTitlePreference {
  return isVideoTitlePreference(value) ? value : "translated";
}
