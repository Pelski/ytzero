import type { Context, Hono } from "hono";
import { requestOrigin } from "../../auth";
import { database } from "../../database";
import { getUserSetting } from "../../db";
import { log } from "../../logger";
import { ensureOnDemandVideo } from "../../onDemandVideoImport";
import { searchQuerySuggestions } from "../../searchSuggestions";
import { videoSelect } from "../../videoSelect";
import { searchYouTube, type ChannelSearchResult, type SearchResult } from "../../youtube";
import { fetchVideoComments, validYouTubeVideoId } from "../../youtubeComments";
import { normalizeWatchCommentsLimit } from "../../../../shared/watchComments";
import {
  channelVideos,
  feedVideos,
  followedChannelPlaylistVideos,
  pageNumber,
  PAGE_SIZE,
  type ChannelTab,
} from "./catalogQueries";
import { authenticated, errorMessage } from "./routeSupport";
import { servedDownload } from "./servedDownload";
import {
  channelFromRow,
  channelFromSearchResult,
  commentsFrom,
  videoFromSearchResult,
  type ChannelRowLike,
} from "./shapes";
import { invidiousStats } from "./stats";
import { localPlaylist, localPlaylistNumber } from "./playlists";
import { videoDetail, type DetailRow } from "./videoDetail";

const MAX_QUERY_LENGTH = 200;
const COMMENTS_LIMIT_CAP = 100;

/**
 * The catalogue an Invidious client browses.
 *
 * Lists are answered from this library rather than from YouTube: a channel's
 * videos are the ones this server has collected, and the home lists are the
 * profile's own feed. Only search, a video the library has not seen yet, and
 * comments reach YouTube, and only for a signed-in profile.
 */
export function registerBrowseRoutes(app: Hono): void {
  app.get("/api/v1/stats", authenticated((c) => c.json(invidiousStats())));

  // Yattee probes for PeerTube first, on a path that would otherwise reach the session-guarded API.
  app.get("/api/v1/config", (c) => c.json({ error: "not found" }, 404));

  app.get("/api/v1/search", authenticated(async (c, { userId }) => {
    const query = c.req.query("q")?.trim().slice(0, MAX_QUERY_LENGTH);
    const type = c.req.query("type") ?? "all";
    // Upstream search yields one page; a later page is empty so scrolling clients stop instead of looping.
    if (!query || type === "playlist" || pageNumber(c.req.query("page")) > 1) return c.json([]);
    let found: { results: SearchResult[]; channels: ChannelSearchResult[] };
    try {
      found = await searchYouTube(query, userId);
    } catch (error) {
      log.warn("invidious.search_failed", { error: errorMessage(error) });
      return c.json({ error: "search unavailable" }, 502);
    }
    return c.json([
      ...(type === "video" ? [] : found.channels.map(channelFromSearchResult)),
      ...(type === "channel" ? [] : found.results.map((result) => videoFromSearchResult(result))),
    ]);
  }));

  app.get("/api/v1/search/suggestions", authenticated(async (c, { userId }) => {
    const query = c.req.query("q")?.trim().slice(0, MAX_QUERY_LENGTH);
    if (!query) return c.json({ query: "", suggestions: [] });
    const suggestions = await searchQuerySuggestions(query, userId, getUserSetting(userId, "language"), c.req.raw.signal).catch(() => []);
    return c.json({ query, suggestions });
  }));

  app.get("/api/v1/videos/:id", authenticated(async (c, { userId }) => {
    const videoId = c.req.param("id") ?? "";
    // Validated before anything is fetched: this is the one route where an id the library has never seen reaches YouTube.
    if (!validYouTubeVideoId(videoId)) return c.json({ error: "invalid video id" }, 400);
    // A video reached from search is not in the library yet; importing it is what opening it in the web interface does.
    await ensureOnDemandVideo(videoId, userId).catch(() => {});
    const row = await database.prepare(`${videoSelect(userId)} WHERE v.video_id = ?`).get(videoId) as DetailRow | null;
    if (!row) return c.json({ error: "not found" }, 404);
    return c.json(await videoDetail(userId, row, requestOrigin(c), await servedDownload(userId, videoId)));
  }));

  app.get("/api/v1/comments/:id", authenticated(async (c, { userId }) => {
    const videoId = c.req.param("id") ?? "";
    if (!validYouTubeVideoId(videoId)) return c.json({ error: "invalid video id" }, 400);
    const empty = { commentCount: 0, videoId, comments: [] as unknown[] };
    if (getUserSetting(userId, "watch_show_comments") === "disabled") return c.json(empty);
    try {
      const limit = Math.min(COMMENTS_LIMIT_CAP, normalizeWatchCommentsLimit(getUserSetting(userId, "watch_comments_limit")));
      const result = await fetchVideoComments(userId, videoId, "top", limit);
      return c.json({ ...commentsFrom(result.comments), videoId });
    } catch (error) {
      log.warn("invidious.comments_failed", { videoId, error: errorMessage(error) });
      return c.json(empty);
    }
  }));

  app.get("/api/v1/channels/:id", authenticated(async (c) => {
    const channelId = c.req.param("id") ?? "";
    const row = await database.prepare("SELECT channel_id, title, custom_title, thumbnail, subscriber_count, about_json FROM channels WHERE channel_id = ?")
      .get(channelId) as (ChannelRowLike & { about_json: string | null }) | null;
    if (!row) return c.json({ error: "not found" }, 404);
    let about: { description?: unknown; banner?: unknown } = {};
    try { about = JSON.parse(row.about_json ?? "{}"); } catch {}
    const document = channelFromRow({
      ...row,
      description: typeof about.description === "string" ? about.description : "",
      banner: typeof about.banner === "string" ? about.banner : "",
    });
    return c.json({ ...document, latestVideos: await channelVideos(channelId, 1, "videos") });
  }));

  const channelTab = (tab: ChannelTab) => authenticated(async (c: Context) => {
    const page = pageNumber(c.req.query("continuation"));
    const videos = await channelVideos(c.req.param("id") ?? "", page, tab);
    return c.json({ videos, continuation: videos.length < PAGE_SIZE ? null : String(page + 1) });
  });
  app.get("/api/v1/channels/:id/videos", channelTab("videos"));
  app.get("/api/v1/channels/:id/shorts", channelTab("shorts"));
  app.get("/api/v1/channels/:id/streams", channelTab("streams"));

  app.get("/api/v1/channels/:id/playlists", authenticated(async (c) => {
    const channelId = c.req.param("id") ?? "";
    const channel = await database.prepare("SELECT COALESCE(custom_title, title) AS title FROM channels WHERE channel_id = ?")
      .get<{ title: string }>(channelId);
    if (!channel) return c.json({ error: "not found" }, 404);
    const rows = await database.prepare(
      "SELECT playlist_id, title, thumbnail, video_count FROM channel_playlists WHERE channel_id = ? ORDER BY updated_at DESC LIMIT 100",
    ).all<{ playlist_id: string; title: string; thumbnail: string; video_count: string }>(channelId);
    return c.json({
      playlists: rows.map((row) => ({
        type: "playlist",
        playlistId: row.playlist_id,
        title: row.title,
        author: channel.title,
        authorId: channelId,
        videoCount: Math.trunc(Number(String(row.video_count).replace(/\D/g, ""))) || 0,
        playlistThumbnail: row.thumbnail,
      })),
      continuation: null,
    });
  }));

  app.get("/api/v1/playlists/:id", authenticated(async (c, { userId }) => {
    const playlistId = c.req.param("id") ?? "";
    // A client picks between the public and the account route from the id; ours still open when asked for here.
    if (localPlaylistNumber(playlistId) !== null) {
      const own = await localPlaylist(userId, playlistId, pageNumber(c.req.query("page")));
      return own ? c.json(own) : c.json({ error: "not found" }, 404);
    }
    const playlist = await database.prepare(
      `SELECT p.playlist_id, p.title, p.channel_id, COALESCE(c.custom_title, c.title) AS author
         FROM channel_playlists p JOIN channels c ON c.channel_id = p.channel_id WHERE p.playlist_id = ?`,
    ).get<{ playlist_id: string; title: string; channel_id: string; author: string }>(playlistId);
    if (!playlist) return c.json({ error: "not found" }, 404);
    const videos = await followedChannelPlaylistVideos(playlistId);
    return c.json({
      type: "playlist",
      playlistId: playlist.playlist_id,
      title: playlist.title,
      author: playlist.author,
      authorId: playlist.channel_id,
      description: "",
      videoCount: videos.length,
      viewCount: 0,
      videos,
    });
  }));

  /*
   * A client's home asks for what is trending and popular. Nothing here scrapes
   * either; both answer with what this instance is for: the profile's own feed.
   */
  const home = authenticated(async (c, { userId }) => c.json(await feedVideos(userId, PAGE_SIZE * 2, 0)));
  app.get("/api/v1/trending", home);
  app.get("/api/v1/popular", home);
}

