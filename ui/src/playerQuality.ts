/** One quality the server can stream for a video (`options.json` on the direct HLS route). */
export interface DirectQuality {
  /** Sent back as `q`, for example `1440-av01`. */
  id: string;
  /** The picture's short side: a portrait 1080x1920 video is "1080p". */
  resolution: number;
  fps: number;
  codec: "avc1" | "av01";
  /** Full codec string, to ask the browser whether it decodes exactly this profile. */
  codecs: string;
}

/** One audio language the server can stream for a video. */
export interface DirectAudioTrack {
  /** Language code, sent back after `~` in `q`. */
  id: string;
  original: boolean;
  /** The track a video starts with: what the profile's dubbed-audio preference picks. */
  default: boolean;
}

export interface DirectStreamOptions {
  qualities: DirectQuality[];
  /** Empty unless the video has at least two languages. */
  audioTracks: DirectAudioTrack[];
  /** The quality the default stream (no `q`) plays. */
  defaultQuality: string;
}

/** What the viewer picked; null means the server's default for that part. */
export interface StreamChoice {
  quality: string | null;
  audio: string | null;
}

export const DEFAULT_STREAM_CHOICE: StreamChoice = { quality: null, audio: null };

export function isDefaultChoice(choice: StreamChoice): boolean {
  return choice.quality === null && choice.audio === null;
}

/** The `q` value for a choice, or null for the default stream. */
export function choiceQuery(choice: StreamChoice): string | null {
  if (isDefaultChoice(choice)) return null;
  return `${choice.quality ?? ""}${choice.audio ? `~${choice.audio}` : ""}`;
}

/** `src` asking for the choice; the default stream keeps the plain address. */
export function withStreamChoice(src: string, choice: StreamChoice): string {
  const query = choiceQuery(choice);
  if (!query) return src;
  return `${src}${src.includes("?") ? "&" : "?"}q=${encodeURIComponent(query)}`;
}

/** `1080p`, `1080p60`, `2160p 4K`. */
export function qualityLabel(quality: Pick<DirectQuality, "resolution" | "fps">): string {
  const rate = quality.fps > 30 ? Math.round(quality.fps) : "";
  return `${quality.resolution}p${rate}${quality.resolution >= 2160 ? " 4K" : ""}`;
}

export function videoContentType(quality: Pick<DirectQuality, "codecs">): string {
  return `video/mp4; codecs="${quality.codecs},mp4a.40.2"`;
}

/**
 * One menu row per resolution. A resolution with both codecs uses AV1 when the
 * viewer prefers it and H.264 otherwise; a resolution with only one codec uses
 * that one. Entries the browser cannot decode never get a row.
 */
export function qualityRows(
  qualities: DirectQuality[],
  { preferAv1, canPlay }: { preferAv1: boolean; canPlay: (quality: DirectQuality) => boolean },
): DirectQuality[] {
  const wanted: DirectQuality["codec"] = preferAv1 ? "av01" : "avc1";
  const byResolution = new Map<number, DirectQuality[]>();
  for (const quality of qualities) {
    if (!canPlay(quality)) continue;
    byResolution.set(quality.resolution, [...(byResolution.get(quality.resolution) ?? []), quality]);
  }
  return [...byResolution]
    .sort(([left], [right]) => right - left)
    .map(([, candidates]) => candidates.find((quality) => quality.codec === wanted) ?? candidates[0]!);
}

/** Whether any resolution is offered in both codecs, so the codec preference matters. */
export function hasCodecChoice(qualities: DirectQuality[], canPlay: (quality: DirectQuality) => boolean): boolean {
  const codecsByResolution = new Map<number, Set<string>>();
  for (const quality of qualities) {
    if (!canPlay(quality)) continue;
    const codecs = codecsByResolution.get(quality.resolution) ?? new Set<string>();
    codecs.add(quality.codec);
    codecsByResolution.set(quality.resolution, codecs);
  }
  return [...codecsByResolution.values()].some((codecs) => codecs.size > 1);
}

/** The audio track playing: the viewer's pick, else the one the server starts with. */
export function activeAudioTrack(options: DirectStreamOptions | null, choice: StreamChoice): string | null {
  if (!options || options.audioTracks.length < 2) return null;
  return choice.audio ?? options.audioTracks.find((track) => track.default)?.id ?? null;
}

/** The entry the default stream plays, for the "Auto" row's label. */
export function defaultQuality(options: DirectStreamOptions | null): DirectQuality | null {
  return options?.qualities.find((quality) => quality.id === options.defaultQuality) ?? null;
}

/** The quality shown as playing: the viewer's pick, else what the default stream plays. */
export function activeQuality(options: DirectStreamOptions | null, choice: StreamChoice): DirectQuality | null {
  if (!options) return null;
  return choice.quality === null
    ? defaultQuality(options)
    : options.qualities.find((quality) => quality.id === choice.quality) ?? null;
}

/**
 * Whether this browser can play a codec in the HLS path in use. hls.js feeds
 * Media Source Extensions; Apple browsers play HLS natively and answer through
 * `canPlayType`.
 */
export function browserCanPlay(
  quality: Pick<DirectQuality, "codecs">,
  environment: {
    nativeHls: boolean;
    mediaSource?: { isTypeSupported(type: string): boolean } | null;
    canPlayType: (type: string) => string;
  },
): boolean {
  const type = videoContentType(quality);
  if (!environment.nativeHls && environment.mediaSource) return environment.mediaSource.isTypeSupported(type);
  return environment.canPlayType(type) !== "";
}
