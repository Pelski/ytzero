import { database } from "../../database";
import { LIST_COLUMNS } from "./catalogQueries";
import { videoFromRow } from "./shapes";
import type { DetailRow } from "./videoDetail";

/**
 * This library's own playlists, in the shape a client fetches them.
 *
 * Yattee decides how to open a playlist from its id alone: ids starting with
 * `IVPL` are an account's playlists and go to `/api/v1/auth/playlists/{id}`,
 * anything else is public. Ours are an account's, so they wear that prefix;
 * `ytz` keeps them out of the space of real Invidious ids and carries our number.
 */
const PREFIX = "IVPLytz";
export const PLAYLIST_PAGE = 100;
const MAX_PLAYLISTS = 100;

export function localPlaylistId(id: number): string {
  return `${PREFIX}${id}`;
}

export function localPlaylistNumber(playlistId: string): number | null {
  if (!playlistId.startsWith(PREFIX)) return null;
  const digits = playlistId.slice(PREFIX.length);
  if (!/^\d+$/.test(digits)) return null;
  const id = Number(digits);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

interface PlaylistRow { id: number; name: string }

async function videosIn(playlistId: number, page: number) {
  const rows = await database.prepare(
    `SELECT ${LIST_COLUMNS}
       FROM videos v
       JOIN channels c ON c.channel_id = v.channel_id
       JOIN user_playlist_videos pv ON pv.video_id = v.video_id AND pv.playlist_id = ?
      WHERE COALESCE(v.is_private, 0) = 0 AND COALESCE(v.is_unavailable, 0) = 0
      ORDER BY pv.position, pv.added_at, pv.video_id
      LIMIT ? OFFSET ?`,
  ).all(playlistId, PLAYLIST_PAGE, (page - 1) * PLAYLIST_PAGE) as DetailRow[];
  // `index` is what a client dedupes overlapping pages by, so it counts from the start of the playlist.
  return rows.map((row, offset) => {
    const index = (page - 1) * PLAYLIST_PAGE + offset;
    return { ...videoFromRow(row), index, indexId: String(index) };
  });
}

async function documentFor(playlist: PlaylistRow, author: string, page: number) {
  const count = await database.prepare("SELECT COUNT(*) AS count FROM user_playlist_videos WHERE playlist_id = ?")
    .get<{ count: number }>(playlist.id);
  return {
    type: "invidiousPlaylist",
    title: playlist.name,
    playlistId: localPlaylistId(playlist.id),
    author,
    authorId: "",
    authorUrl: "",
    authorThumbnails: [] as unknown[],
    description: "",
    descriptionHtml: "",
    videoCount: Number(count?.count ?? 0),
    viewCount: 0,
    isListed: false,
    videos: await videosIn(playlist.id, page),
  };
}

async function profileName(userId: number): Promise<string> {
  return (await database.prepare("SELECT name FROM users WHERE id = ?").get<{ name: string }>(userId))?.name ?? "";
}

export async function listLocalPlaylists(userId: number) {
  const playlists = await database.prepare("SELECT id, name FROM user_playlists WHERE user_id = ? ORDER BY sort_order, id LIMIT ?")
    .all<PlaylistRow>(userId, MAX_PLAYLISTS);
  const author = await profileName(userId);
  return Promise.all(playlists.map((playlist) => documentFor(playlist, author, 1)));
}

/** One playlist, only if this profile owns it. */
export async function localPlaylist(userId: number, playlistId: string, page: number) {
  const id = localPlaylistNumber(playlistId);
  if (id === null) return null;
  const playlist = await database.prepare("SELECT id, name FROM user_playlists WHERE id = ? AND user_id = ?")
    .get<PlaylistRow>(id, userId);
  return playlist ? documentFor(playlist, await profileName(userId), page) : null;
}
