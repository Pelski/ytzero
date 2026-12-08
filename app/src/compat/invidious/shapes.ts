import { parseVideoDurationSeconds as durationSeconds } from "../../shortClassification";
import { relativePublishedAt, type ChannelSearchResult, type PublishedAgo, type SearchResult } from "../../youtube";
import type { VideoComment } from "../../youtubeComments";

/**
 * The documents Invidious clients decode.
 *
 * Pure on purpose: plain values in, plain values out, so the shapes a client
 * depends on are asserted without a database, network or server. Two fields
 * decide whether a client works at all. `lengthSeconds` is required by Yattee's
 * model — one video without it fails the decode of the whole list — so it is
 * always a number (zero when unknown). `authorId` is likewise always a string.
 */

export interface InvidiousThumbnail {
  quality: string;
  url: string;
  width: number;
  height: number;
}

/** Sizes a client may pick from, best first; a stored uploader-chosen image wins the first slot. */
export function videoThumbnails(videoId: string, stored: string | null | undefined): InvidiousThumbnail[] {
  const derived: InvidiousThumbnail[] = [
    { quality: "maxres", url: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`, width: 1280, height: 720 },
    { quality: "high", url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, width: 480, height: 360 },
    { quality: "medium", url: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`, width: 320, height: 180 },
    { quality: "default", url: `https://i.ytimg.com/vi/${videoId}/default.jpg`, width: 120, height: 90 },
  ];
  if (!stored) return derived;
  const known = derived.find((thumbnail) => thumbnail.url === stored);
  if (known) return [known, ...derived.filter((thumbnail) => thumbnail !== known)];
  return [{ quality: "maxres", url: stored, width: 1280, height: 720 }, ...derived];
}

/** A scraped "1.2M subscribers" / "12 k abonnés" as an integer of the right magnitude. */
export function subscriberCount(text: string | null | undefined): number {
  if (!text) return 0;
  const cleaned = text.replace(/\u00a0|\u202f/g, " ").replace(/,(\d)/, ".$1");
  const match = /(\d+(?:\.\d+)?)\s*([kKmMbB])?/.exec(cleaned);
  if (!match) return 0;
  const scale = { k: 1e3, m: 1e6, b: 1e9 }[(match[2] ?? "").toLowerCase()] ?? 1;
  return Math.round(Number(match[1]) * scale);
}

export function channelThumbnails(url: string | null | undefined): InvidiousThumbnail[] {
  if (!url) return [];
  return [512, 176, 88, 48].map((size) => ({ quality: `${size}`, url, width: size, height: size }));
}

function publishedSeconds(publishedAt: string | null | undefined): number | null {
  if (!publishedAt) return null;
  const ms = Date.parse(publishedAt);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function publishedTextFrom(published: PublishedAgo | null | undefined): string | undefined {
  if (!published) return undefined;
  const value = Math.max(0, Math.round(published.value));
  return `${value} ${published.unit}${value === 1 ? "" : "s"} ago`;
}

export interface VideoRowLike {
  video_id: string;
  title: string;
  description?: string | null;
  thumbnail?: string | null;
  published_at?: string | null;
  live_status?: string | null;
  views?: number | null;
  likes?: number | null;
  duration?: string | null;
  channel_id: string;
  channel_title?: string | null;
}

export interface InvidiousVideo {
  type: "video";
  videoId: string;
  title: string;
  author: string;
  authorId: string;
  authorUrl: string;
  lengthSeconds: number;
  videoThumbnails: InvidiousThumbnail[];
  description?: string;
  published?: number;
  publishedText?: string;
  viewCount?: number;
  likeCount?: number;
  liveNow: boolean;
  isUpcoming: boolean;
}

export function videoFromRow(row: VideoRowLike): InvidiousVideo {
  const published = publishedSeconds(row.published_at);
  return {
    type: "video",
    videoId: row.video_id,
    title: row.title,
    author: row.channel_title ?? "",
    authorId: row.channel_id,
    authorUrl: `/channel/${row.channel_id}`,
    lengthSeconds: durationSeconds(row.duration) ?? 0,
    videoThumbnails: videoThumbnails(row.video_id, row.thumbnail),
    description: row.description ?? "",
    ...(published === null ? {} : { published }),
    ...(row.views == null ? {} : { viewCount: row.views }),
    ...(row.likes == null ? {} : { likeCount: row.likes }),
    liveNow: row.live_status === "live",
    isUpcoming: row.live_status === "upcoming",
  };
}

export function videoFromSearchResult(result: SearchResult, now = new Date()): InvidiousVideo {
  const at = result.published ? relativePublishedAt(result.published, now) : null;
  const published = publishedSeconds(at);
  const publishedText = publishedTextFrom(result.published);
  return {
    type: "video",
    videoId: result.videoId,
    title: result.title,
    author: result.channelTitle,
    authorId: result.channelId ?? "",
    authorUrl: result.channelId ? `/channel/${result.channelId}` : "",
    lengthSeconds: durationSeconds(result.duration) ?? 0,
    videoThumbnails: videoThumbnails(result.videoId, result.thumbnail),
    ...(published === null ? {} : { published }),
    ...(publishedText === undefined ? {} : { publishedText }),
    ...(result.viewCount == null ? {} : { viewCount: result.viewCount }),
    liveNow: false,
    isUpcoming: false,
  };
}

export interface ChannelRowLike {
  channel_id: string;
  title?: string | null;
  custom_title?: string | null;
  thumbnail?: string | null;
  subscriber_count?: string | number | null;
  /** From the cached "about" payload when the library has one. */
  description?: string | null;
  banner?: string | null;
}

export function channelFromRow(row: ChannelRowLike) {
  return {
    type: "channel" as const,
    authorId: row.channel_id,
    author: row.custom_title || row.title || "",
    authorUrl: `/channel/${row.channel_id}`,
    authorThumbnails: channelThumbnails(row.thumbnail),
    authorBanners: channelThumbnails(row.banner),
    authorVerified: false,
    description: row.description ?? "",
    descriptionHtml: escapeHtml(row.description ?? ""),
    subCount: typeof row.subscriber_count === "number" ? row.subscriber_count : subscriberCount(row.subscriber_count),
    totalViews: 0,
    isFamilyFriendly: true,
    allowedRegions: [] as string[],
    latestVideos: [] as InvidiousVideo[],
    relatedChannels: [] as unknown[],
  };
}

export function channelFromSearchResult(channel: ChannelSearchResult) {
  return {
    type: "channel" as const,
    authorId: channel.channelId,
    author: channel.title,
    authorUrl: `/channel/${channel.channelId}`,
    authorThumbnails: channelThumbnails(channel.thumbnail),
    authorVerified: false,
    description: "",
    descriptionHtml: "",
    subCount: subscriberCount(channel.subscriberCount),
    videoCount: Math.trunc(Number(channel.videoCount.replace(/\D/g, ""))) || 0,
  };
}

/**
 * Top-level comments only. yt-dlp returns one flat list with a `parent` on each
 * reply; a comment states how many replies it has instead of minting
 * continuation tokens for threads nobody has opened.
 */
export function commentsFrom(comments: readonly VideoComment[]) {
  const replyCounts = new Map<string, number>();
  for (const comment of comments) {
    if (!comment.parent || comment.parent === "root") continue;
    replyCounts.set(comment.parent, (replyCounts.get(comment.parent) ?? 0) + 1);
  }
  return {
    commentCount: comments.length,
    videoId: "",
    comments: comments
      .filter((comment) => !comment.parent || comment.parent === "root")
      .map((comment) => ({
        commentId: comment.id,
        author: comment.author,
        authorId: comment.authorId ?? "",
        authorUrl: comment.authorId ? `/channel/${comment.authorId}` : "",
        authorThumbnails: channelThumbnails(comment.authorThumbnail),
        authorIsChannelOwner: comment.authorIsUploader,
        content: comment.text,
        contentHtml: escapeHtml(comment.text),
        ...(comment.timestamp == null ? {} : { published: comment.timestamp }),
        ...(comment.timeText ? { publishedText: comment.timeText } : {}),
        likeCount: comment.likeCount,
        isEdited: false,
        isPinned: comment.isPinned,
        replies: replyCounts.has(comment.id) ? { replyCount: replyCounts.get(comment.id)!, continuation: "" } : undefined,
      })),
  };
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");
}
