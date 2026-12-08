import { existsSync } from "node:fs";
import { getDownload, listSubtitleFiles } from "../../downloader";
import { log } from "../../logger";
import { availableSubtitlesForVideo, normalizeSubtitleLanguage } from "../../subtitleAvailability";
import { subtitleLanguageLabel } from "../../subtitleLanguages";
import { captionPreferences } from "./captionLanguages";
import { signedCaptionPath, signedMediaUrl } from "./signedLinks";
import type { ServedDownload } from "./servedDownload";
import { channelThumbnails, escapeHtml, videoFromRow, type VideoRowLike } from "./shapes";

export interface DetailRow extends VideoRowLike {
  channel_thumbnail?: string | null;
  channel_subscriber_count?: string | null;
  members_only?: number | null;
  is_private?: number | null;
  is_unavailable?: number | null;
}

/**
 * How long a video's document may wait on subtitles nobody has resolved yet.
 * Resolution is a yt-dlp run of several seconds and the player has not been told
 * where the video is until it returns. Past the budget the document goes out
 * without them; the run finishes into the metadata cache regardless, so
 * reopening the video has them.
 */
const CAPTION_BUDGET_MS = 2_500;

interface CaptionTrack { lang: string; label: string }

async function captionTracks(userId: number, videoId: string): Promise<CaptionTrack[]> {
  const tracks = new Map<string, CaptionTrack>();
  if (await getDownload(userId, videoId)) {
    for (const file of await listSubtitleFiles(videoId)) {
      if (!existsSync(file.path)) continue;
      const lang = normalizeSubtitleLanguage(file.lang);
      tracks.set(lang, { lang, label: subtitleLanguageLabel(lang) });
    }
  }
  let budget: ReturnType<typeof setTimeout> | undefined;
  try {
    const available = await Promise.race([
      availableSubtitlesForVideo(userId, videoId, captionPreferences(userId)),
      new Promise<null>((resolve) => { budget = setTimeout(() => resolve(null), CAPTION_BUDGET_MS); }),
    ]);
    for (const subtitle of available ?? []) if (!tracks.has(subtitle.lang)) tracks.set(subtitle.lang, { lang: subtitle.lang, label: subtitle.label });
  } catch (error) {
    log.warn("invidious.captions_unresolved", { videoId, error: error instanceof Error ? error.message : String(error) });
  } finally {
    clearTimeout(budget);
  }
  return [...tracks.values()];
}

/** Baseline H.264 and AAC-LC: what YouTube's own progressive MP4 (the relay) carries. */
const RELAY_CODECS = "avc1.42001E, mp4a.40.2";
/** A kept copy is always H.264/AAC (converted when the download was not); High profile, as x264 writes by default. */
const DOWNLOAD_CODECS = "avc1.640028, mp4a.40.2";

/** The single muxed file this server can hand a player: its kept H.264/AAC copy when it has one, otherwise the profile's progressive stream. */
function muxedStream(url: string, label: number, codecs: string) {
  return {
    url,
    itag: label >= 720 ? "22" : "18",
    type: `video/mp4; codecs="${codecs}"`,
    container: "mp4",
    quality: label >= 720 ? "hd720" : "medium",
    qualityLabel: `${label}p`,
    resolution: `${label}p`,
    size: `${Math.round((label * 16) / 9)}x${label}`,
  };
}

/**
 * One video as a client expects it.
 *
 * The stream it names is this server's own, never a YouTube address: a CDN link
 * resolved with this instance's cookies answers 403 to the phone that follows
 * it. The link is signed, short-lived and bound to the asking profile.
 */
export async function videoDetail(userId: number, row: DetailRow, origin: string, served: ServedDownload | null) {
  const playable = !row.members_only && !row.is_private && !row.is_unavailable && !["live", "upcoming"].includes(row.live_status ?? "");
  const tracks = await captionTracks(userId, row.video_id);
  return {
    ...videoFromRow(row),
    descriptionHtml: escapeHtml(row.description ?? ""),
    authorThumbnails: channelThumbnails(row.channel_thumbnail),
    authorVerified: false,
    subCountText: row.channel_subscriber_count ?? "",
    allowRatings: true,
    isFamilyFriendly: true,
    isListed: !row.is_private,
    genre: "",
    keywords: [] as string[],
    formatStreams: playable ? [muxedStream(await signedMediaUrl(origin, userId, row.video_id), served?.height ?? 360, served ? DOWNLOAD_CODECS : RELAY_CODECS)] : [],
    // Separate video-only tracks would need assembly this server does not do; the muxed file is the whole offer.
    adaptiveFormats: [] as unknown[],
    captions: await Promise.all(tracks.map(async (track) => ({
      label: track.label,
      language_code: track.lang,
      languageCode: track.lang,
      url: await signedCaptionPath(userId, row.video_id, track.lang),
    }))),
    storyboards: [] as unknown[],
    recommendedVideos: [] as unknown[],
    dashUrl: "",
    hlsUrl: "",
  };
}
