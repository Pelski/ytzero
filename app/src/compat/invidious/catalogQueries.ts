import { database } from "../../database";
import { feedSortSql, feedVisibilityWhere } from "../../feedQuery";
import { videoSelect } from "../../videoSelect";
import { ownerVideoTitleSql } from "../../videoTitleSql";
import { videoFromRow, type InvidiousVideo } from "./shapes";
import type { DetailRow } from "./videoDetail";

/** Columns a list entry needs, from the library's own catalogue. */
export const listColumns = () => `
  v.video_id, ${ownerVideoTitleSql()} AS title, v.description, v.thumbnail, v.published_at, v.live_status,
  v.views, v.likes, v.duration, v.channel_id,
  COALESCE(c.custom_title, c.title) AS channel_title
`;
export const FROM_VIDEOS = "FROM videos v JOIN channels c ON c.channel_id = v.channel_id";
const VISIBLE = "COALESCE(v.is_private, 0) = 0 AND COALESCE(v.is_unavailable, 0) = 0 AND COALESCE(v.members_only, 0) = 0";

export const PAGE_SIZE = 30;
export const MAX_FEED_PAGE_SIZE = 200;

export function pageNumber(asked: string | undefined): number {
  const page = Math.trunc(Number(asked));
  return Number.isFinite(page) && page > 1 ? Math.min(page, 10_000) : 1;
}

export function feedWindow(maxResults: string | undefined, page: string | undefined): { limit: number; offset: number } {
  const wanted = Math.trunc(Number(maxResults));
  const limit = Number.isFinite(wanted) && wanted > 0 ? Math.min(wanted, MAX_FEED_PAGE_SIZE) : 60;
  return { limit, offset: (pageNumber(page) - 1) * limit };
}

/**
 * The profile's main feed, exactly as the web interface composes it
 * (subscriptions, followed playlists, hiding rules, age limit), as a list.
 * The order is total: two videos published in the same second must not land
 * either side of a page boundary, once in each or in neither.
 */
export async function feedVideos(userId: number, limit: number, offset: number): Promise<InvidiousVideo[]> {
  const { where, params } = feedVisibilityWhere({}, userId);
  const rows = await database.prepare(
    `${videoSelect(userId)} WHERE ${where.join(" AND ")} ORDER BY ${feedSortSql("published")} DESC, v.video_id DESC LIMIT ? OFFSET ?`,
  ).all(...params, limit, offset) as DetailRow[];
  return rows.map(videoFromRow);
}

export type ChannelTab = "videos" | "shorts" | "streams";

export async function channelVideos(channelId: string, page: number, tab: ChannelTab): Promise<InvidiousVideo[]> {
  const filter = tab === "shorts" ? "AND v.is_short = 1"
    : tab === "streams" ? "AND v.live_status IN ('live', 'was_live')"
    : "AND COALESCE(v.is_short, 0) = 0";
  const rows = await database.prepare(
    `SELECT ${listColumns()} ${FROM_VIDEOS}
      WHERE v.channel_id = ? AND ${VISIBLE} AND v.published_at IS NOT NULL AND v.published_at != '' ${filter}
      ORDER BY v.published_at DESC, v.video_id DESC LIMIT ? OFFSET ?`,
  ).all(channelId, PAGE_SIZE, (page - 1) * PAGE_SIZE) as DetailRow[];
  return rows.map(videoFromRow);
}

export async function followedChannelPlaylistVideos(playlistId: string): Promise<InvidiousVideo[]> {
  const rows = await database.prepare(
    `SELECT ${listColumns()} ${FROM_VIDEOS}
       JOIN channel_playlist_videos pv ON pv.video_id = v.video_id AND pv.playlist_id = ?
      WHERE ${VISIBLE}
      ORDER BY pv.position, pv.discovered_at DESC, v.video_id LIMIT 500`,
  ).all(playlistId) as DetailRow[];
  return rows.map((row, index) => ({ ...videoFromRow(row), index } as InvidiousVideo));
}
