import type { YtdlpHttpHeaders } from "./ytdlpHttpHeaders";

/** One signed media format yt-dlp resolved for a direct stream. */
export interface DirectVideoMediaSource {
  formatId: string;
  url: string;
  expiresAt: number;
  codec: string;
  width: number | null;
  height: number | null;
  fps: number | null;
  bitrate: number | null;
  channels: number | null;
  httpHeaders: YtdlpHttpHeaders;
  /** Audio only: BCP 47 language of a dubbed or original track, when listed. */
  language: string | null;
  /** Audio only: the track YouTube marks as the video's original language. */
  originalLanguage: boolean;
}

/** Sources a session can be built from, before the viewer's choice is applied. */
export interface DirectVideoChoiceSources {
  video: DirectVideoMediaSource;
  audio: DirectVideoMediaSource;
  expiresAt: number;
  /** Every SDR H.264/AV1 MP4 video format yt-dlp listed. */
  alternatives: DirectVideoMediaSource[];
  /** The best AAC format of each audio language, original language first. */
  audioAlternatives: DirectVideoMediaSource[];
}

/** One row of the player's quality menu. */
export interface DirectVideoQuality {
  /** The `q` value that asks for this entry, like `1440-av01`. */
  id: string;
  /** The picture's short side, so a portrait 1080x1920 video is "1080p". */
  resolution: number;
  fps: number;
  codec: "avc1" | "av01";
  /** Full codec string, so the browser can be asked whether it decodes this exact profile. */
  codecs: string;
}

/** One row of the player's audio track menu. */
export interface DirectAudioTrack {
  /** The language code the player sends back after `~`. */
  id: string;
  original: boolean;
  /** The track playback starts with: what the profile's dubbed-audio preference picks. */
  default: boolean;
}

/**
 * `q` names a quality (`1440-av01`), an audio language (`~de`), or both
 * (`1080-avc1~de`). `(?=.)` rejects an empty value.
 */
export const DIRECT_CHOICE_PATTERN = /^(?=.)(?:(\d{2,4})-(avc1|av01))?(?:~([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?))?$/;

/** The audio languages a `q` can name: yt-dlp's `en`, `pt-BR`, `zh-Hans`, `es-419`. */
export const DIRECT_AUDIO_LANGUAGE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;

export type DirectChoiceParse = { kind: "ok"; choice: string | null } | { kind: "invalid" };

/** A missing `q` is the profile's default stream; anything else must match the pattern. */
export function parseDirectChoice(raw: string | null | undefined): DirectChoiceParse {
  if (raw == null) return { kind: "ok", choice: null };
  return DIRECT_CHOICE_PATTERN.test(raw) ? { kind: "ok", choice: raw } : { kind: "invalid" };
}

function codecFamily(source: DirectVideoMediaSource): "avc1" | "av01" {
  return source.codec.startsWith("av01") ? "av01" : "avc1";
}

function shortSide(source: DirectVideoMediaSource): number {
  return Math.min(source.width!, source.height!);
}

/** The `q` quality part that selects this video format. */
export function directQualityId(source: DirectVideoMediaSource): string {
  return `${shortSide(source)}-${codecFamily(source)}`;
}

/** Best format first: taller, then smoother, then higher bitrate. */
export function compareDirectVideos(left: DirectVideoMediaSource, right: DirectVideoMediaSource): number {
  return (shortSide(right) - shortSide(left)) || (right.fps! - left.fps!) || (right.bitrate! - left.bitrate!);
}

/** The menu entries: the best format for each resolution and codec, tallest first. */
export function directVideoQualities(alternatives: DirectVideoMediaSource[]): DirectVideoQuality[] {
  const seen = new Set<string>();
  const result: DirectVideoQuality[] = [];
  for (const source of [...alternatives].sort(compareDirectVideos)) {
    const id = directQualityId(source);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      resolution: shortSide(source),
      fps: Math.round(source.fps!),
      codec: codecFamily(source),
      codecs: source.codec,
    });
  }
  return result;
}

/** The audio menu; empty unless the video has at least two languages to pick from. */
export function directAudioTracks(sources: DirectVideoChoiceSources): DirectAudioTrack[] {
  if (sources.audioAlternatives.length < 2) return [];
  return sources.audioAlternatives.map((source) => ({
    id: source.language!,
    original: source.originalLanguage,
    default: source.language === sources.audio.language,
  }));
}

/**
 * The sources that play for a choice; null when the viewer's format is no longer
 * listed (the player then falls back to the default stream). A null choice is
 * the profile's default stream.
 */
export function sourcesForChoice<T extends DirectVideoChoiceSources>(sources: T, choice: string | null): T | null {
  if (!choice) return sources;
  const [quality, language] = choice.split("~");
  const video = quality ? sources.alternatives.find((source) => directQualityId(source) === quality) : sources.video;
  const audio = language ? sources.audioAlternatives.find((source) => source.language === language) : sources.audio;
  if (!video || !audio) return null;
  return { ...sources, video, audio, expiresAt: Math.min(video.expiresAt, audio.expiresAt) };
}
