import { readdir, realpath, stat, lstat } from "node:fs/promises";
import { basename, isAbsolute, join, parse, resolve, sep } from "node:path";
import { database } from "./database";

const EXTENSIONS: Record<string, true> = { ".mp4": true, ".m4v": true, ".webm": true };

export class LocalChannelError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 400) { super(message); }
}

export function isLocalChannelId(id: string): boolean { return /^local:[0-9a-f-]{36}$/.test(id); }

async function checkedFolder(folder: string): Promise<string> {
  if (!isAbsolute(folder) || folder.includes("\0")) throw new LocalChannelError("an absolute server folder is required");
  const canonical = await realpath(folder).catch(() => { throw new LocalChannelError("folder does not exist or is not accessible"); });
  const folderStat = await stat(canonical).catch(() => { throw new LocalChannelError("folder does not exist or is not accessible"); });
  if (!folderStat.isDirectory() || canonical === parse(canonical).root) throw new LocalChannelError("choose a non-root directory");
  return canonical;
}

export async function createLocalChannel(folder: string, name: string | undefined, userId: number) {
  const canonical = await checkedFolder(folder);
  const title = name?.trim() || basename(canonical);
  if (!title || title.length > 200) throw new LocalChannelError("channel name must contain 1–200 characters");
  const id = `local:${crypto.randomUUID()}`;
  try {
    await database.transaction(async () => {
      await database.prepare("INSERT INTO channels(channel_id,title,url) VALUES(?,?,?)").run(id, title, "");
      await database.prepare("INSERT INTO local_channels(channel_id,folder_path) VALUES(?,?)").run(id, canonical);
      await database.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(?,?,1)").run(userId, id);
    })();
  } catch (error) {
    if (String(error).includes("UNIQUE")) throw new LocalChannelError("this folder is already a local channel", 409);
    throw error;
  }
  try {
    await scanLocalChannel(id);
  } catch (error) {
    await database.prepare("DELETE FROM channels WHERE channel_id=?").run(id);
    throw error;
  }
  return { channel_id: id, title };
}

export async function localChannelFolder(channelId: string): Promise<{ folder_path: string; last_scanned_at: string | null } | null> {
  if (!isLocalChannelId(channelId)) return null;
  return await database.prepare("SELECT folder_path, last_scanned_at FROM local_channels WHERE channel_id=?")
    .get<{ folder_path: string; last_scanned_at: string | null }>(channelId);
}

export async function scanLocalChannel(channelId: string): Promise<{ added: number; removed: number; count: number }> {
  const channel = await localChannelFolder(channelId);
  if (!channel) throw new LocalChannelError("local channel not found", 404);
  const folder = await checkedFolder(channel.folder_path);
  // A moved/replaced directory must not silently rebind an existing channel.
  if (folder !== channel.folder_path) throw new LocalChannelError("configured folder has moved", 409);
  const entries = await readdir(folder, { withFileTypes: true });
  const files: { name: string; title: string; size: number; mtime: number }[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !EXTENSIONS[parse(entry.name).ext.toLowerCase()]) continue;
    const info = await lstat(join(folder, entry.name)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!info?.isFile()) continue;
    files.push({ name: entry.name, title: parse(entry.name).name.replace(/[_]+/g, " ").trim() || entry.name, size: info.size, mtime: Math.floor(info.mtimeMs) });
  }
  // Never mark old videos missing if enumeration/stat failed partway through.
  return await database.transaction(async () => {
    const previous = await database.prepare("SELECT video_id, file_name FROM local_videos WHERE channel_id=?").all<{ video_id: string; file_name: string }>(channelId);
    const byName = new Map(previous.map((video) => [video.file_name, video.video_id]));
    const present = new Set(files.map((file) => file.name));
    const added = files.filter((file) => !byName.has(file.name)).length;
    const removed = previous.filter((video) => !present.has(video.file_name)).length;
    for (const file of files) {
      const id = byName.get(file.name) ?? `local:${crypto.randomUUID()}`;
      await database.prepare(`INSERT INTO videos(video_id,channel_id,title,published_at,is_unavailable,external) VALUES(?,?,?,datetime('now'),0,1)
        ON CONFLICT(video_id) DO UPDATE SET is_unavailable=0,external=1`).run(id, channelId, file.title);
      await database.prepare(`INSERT INTO local_videos(video_id,channel_id,file_name,size_bytes,modified_at_ms) VALUES(?,?,?,?,?)
        ON CONFLICT(video_id) DO UPDATE SET size_bytes=excluded.size_bytes,modified_at_ms=excluded.modified_at_ms`)
        .run(id, channelId, file.name, file.size, file.mtime);
    }
    for (const video of previous) {
      if (!present.has(video.file_name)) await database.prepare("UPDATE videos SET is_unavailable=1 WHERE video_id=?").run(video.video_id);
    }
    await database.prepare("UPDATE local_channels SET last_scanned_at=datetime('now') WHERE channel_id=?").run(channelId);
    return { added, removed, count: files.length };
  })();
}

export async function localVideoPath(videoId: string): Promise<string | null> {
  if (!isLocalChannelId(videoId)) return null;
  const row = await database.prepare(`SELECT lc.folder_path, lv.file_name FROM local_videos lv
    JOIN local_channels lc ON lc.channel_id=lv.channel_id JOIN videos v ON v.video_id=lv.video_id
    WHERE lv.video_id=? AND v.is_unavailable=0`).get<{ folder_path: string; file_name: string }>(videoId);
  if (!row || basename(row.file_name) !== row.file_name || row.file_name === "." || row.file_name === "..") return null;
  const folder = await realpath(row.folder_path).catch(() => null);
  if (!folder || folder !== row.folder_path) return null;
  const path = resolve(folder, row.file_name);
  if (!path.startsWith(folder + sep)) return null;
  const info = await lstat(path).catch(() => null);
  if (!info?.isFile()) return null;
  const target = await realpath(path).catch(() => null);
  return target && target.startsWith(folder + sep) ? target : null;
}
