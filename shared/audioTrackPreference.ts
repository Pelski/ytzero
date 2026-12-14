/**
 * Which audio track a profile plays, streams and downloads when a video has
 * dubbed tracks: the dub in the profile language (2026.12.1 behaviour), or the
 * video's original audio, which yt-dlp picks first without a language filter.
 */
export const AUDIO_TRACK_PREFERENCES = ["dubbed", "original"] as const;

export type AudioTrackPreference = (typeof AUDIO_TRACK_PREFERENCES)[number];

export function isAudioTrackPreference(value: unknown): value is AudioTrackPreference {
  return typeof value === "string" && (AUDIO_TRACK_PREFERENCES as readonly string[]).includes(value);
}

/** Unknown/missing values keep the dub-in-my-language behaviour. */
export function normalizeAudioTrackPreference(value: unknown): AudioTrackPreference {
  return isAudioTrackPreference(value) ? value : "dubbed";
}

/**
 * The dubbed-track language to ask yt-dlp for, or null for the original audio.
 * yt-dlp tags translated tracks with a language plus optional region (fr-FR),
 * so only the primary subtag of the profile language is used.
 */
export function dubbedAudioLanguage(preference: unknown, profileLanguage: string): string | null {
  return normalizeAudioTrackPreference(preference) === "original" ? null : profileLanguage.split("-")[0];
}
