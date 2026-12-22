import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { database, databaseConfig } from "./database";
import { videoTitleSql } from "./videoTitleSql";
import { DB_PATH, getSetting, setSetting } from "./db";
import { downloadCookieAttempts, downloadFormat, isAnonymousAddressRefusal, recordDownloadAttempt, renderDownloadOutputTemplate } from "./downloadStrategy";
import { preferredAudioLanguage } from "./audioLanguage";
import { log } from "./logger";
import { beginMutation, maintenanceActive } from "./maintenance";
import { publishAppEvent, publishAppEventForUser, subscribeToAppEvents } from "./appEvents";
import { notifyDownloadFailed } from "./notifications";
import { createDownloadStreaming } from "./downloadStreaming";
import { createDownloadVideoProgressiveStreaming } from "./downloadVideoProgressiveStreaming";
import { directVideoStreaming } from "./directVideoStreaming";
import { autoDownloadFollowerExistsSql } from "./downloadEligibility";
import { automaticDownloadCandidates, migrateLegacyDownloadAutomation } from "./downloadRules";
import { enqueueScheduledDownloadsForUser, scheduledDownloadsActive } from "./scheduledDownloads";
import { shouldAutoDownloadVideo } from "./downloadContentPolicy";
import {
  DOWNLOADS_DIR,
  YTDLP,
  dlEnabled,
  dlSettings,
  downloadCookiesConfigured,
  downloadCookiesFile,
  invalidateYtdlpStatus,
  migrateLegacyDownloadCookies,
  profileDownloadsEnabled,
  ytdlpJavascriptRuntimeStatus,
  ytdlpAttemptArgs,
  ytdlpStatus,
  type DlSettings,
} from "./downloadConfig";
import { ytdlpSelfUpdate } from "./ytdlpUpdater";
import { recordYtdlpRun } from "./youtubeTraffic";
import { DOWNLOAD_MANIFEST_SUFFIX, recoverDownloadsFromDisk, writeDownloadManifest } from "./downloadRecovery";
import { downloadScheduleAllowsNow } from "./downloadSchedule";
import { backgroundTasksEnabled } from "./deploymentMode";
import { resolveDownloadQuality, type DownloadQuality } from "./downloadSettings";
import { createMobilePlayback } from "./mobilePlayback";
import { createTrickplay } from "./trickplay";
export {
  DL_DEFAULTS,
  dlSettings,
  downloadCookiesConfigured,
  migrateLegacyDownloadCookies,
  removeDownloadCookies,
  saveDownloadCookies,
  ytdlpCommand,
  ytdlpJavascriptRuntimeStatus,
  ytdlpStatus,
} from "./downloadConfig";
export type { DlSettings } from "./downloadConfig";
const MAX_ATTEMPTS = 3;
const RETRY_AFTER_MIN = 30;
const CLEANUP_INTERVAL_MS = 10 * 60_000;
const TICK_INTERVAL_MS = 30_000;
const DOWNLOAD_WORKER_ID = crypto.randomUUID();
const WORKER_HEARTBEAT_INTERVAL_MS = 2_000;
const WORKER_STALE_AFTER_MS = 30_000;
const mobilePlayback = createMobilePlayback(DOWNLOADS_DIR);
const trickplay = createTrickplay();
export { DOWNLOAD_MANIFEST_SUFFIX, writeDownloadManifest };
// ---------- queue state ----------

interface ActiveDownload {
  videoId: string;
  proc: ReturnType<typeof Bun.spawn>;
  percent: number;
  totalBytes: number | null;
  speed: string | null;
  cancelled: boolean;
  // Preempted by a priority download: goes back to the queue and keeps its
  // .part files so yt-dlp resumes instead of restarting.
  preempted: boolean;
}

let active: ActiveDownload | null = null;
let lastProgressEventAt = 0;
let downloaderStarted = false;
let downloaderKickTimer: ReturnType<typeof setTimeout> | null = null;
// Download events are a refresh signal: the broadcast carries no payload, and
// the video id goes only to the profiles that own or requested the download.
const notifyDownloadChanged = (videoId: string) => {
  publishAppEvent("downloads");
  void (async () => {
    const owners = await database.prepare("SELECT user_id FROM download_owners WHERE video_id=? UNION SELECT requested_by_user_id AS user_id FROM downloads WHERE video_id=? AND requested_by_user_id IS NOT NULL").all<{ user_id: number }>(videoId, videoId);
    for (const owner of owners) publishAppEventForUser("downloads", Number(owner.user_id), { videoId });
  })().catch(() => {});
};
const notifyDownloadFailure = async (videoId: string, error: string) => {
  try {
    await notifyDownloadFailed(videoId, error);
  } catch (notificationError) {
    log.warn("downloads.failure_notification_failed", {
      videoId,
      error: notificationError instanceof Error ? notificationError.message : String(notificationError),
    });
  }
};

export async function activeDownloadProgress(): Promise<{ video_id: string; percent: number; total_bytes: number | null; speed: string | null } | null> {
  if (active) return { video_id: active.videoId, percent: active.percent, total_bytes: active.totalBytes, speed: active.speed };
  const row = await database.prepare(`
    SELECT video_id, progress_percent, progress_total_bytes, progress_speed
    FROM downloads WHERE status='downloading' ORDER BY started_at LIMIT 1
  `).get<{ video_id: string; progress_percent: number | null; progress_total_bytes: number | null; progress_speed: string | null }>();
  return row ? { video_id: row.video_id, percent: Number(row.progress_percent ?? 0), total_bytes: row.progress_total_bytes == null ? null : Number(row.progress_total_bytes), speed: row.progress_speed } : null;
}

// ---------- output template ----------
// The template is rendered here (not by yt-dlp) so {channel} can use the
// user's custom channel name and so every produced file shares a known base —
// that's what lets cleanup find sidecars (.nfo, thumbnails, subtitles).

export async function renderOutputTemplate(videoId: string, template: string): Promise<string> {
  const row = await database.prepare(`
    SELECT v.title, v.published_at, v.channel_id,
           COALESCE(c.custom_title, c.title) AS channel_title,
           d.playlist_title
    FROM videos v JOIN channels c ON c.channel_id = v.channel_id
    LEFT JOIN downloads d ON d.video_id = v.video_id
    WHERE v.video_id = ?
  `).get(videoId) as { title: string; published_at: string | null; channel_id: string; channel_title: string; playlist_title: string | null } | null;
  const date = row?.published_at?.slice(0, 10) ?? "";
  const values: Record<string, string> = {
    id: videoId,
    title: row?.title ?? videoId,
    channel: row?.channel_title || row?.channel_id || "",
    channel_id: row?.channel_id ?? "",
    playlist: row?.playlist_title ?? "",
    date,
    year: date.slice(0, 4),
    month: date.slice(5, 7),
    day: date.slice(8, 10),
  };
  return renderDownloadOutputTemplate(template, values, videoId);
}

async function outputBaseFor(videoId: string): Promise<string | null> {
  const row = await database.prepare("SELECT output_base FROM downloads WHERE video_id = ?").get(videoId) as { output_base: string | null } | null;
  return row?.output_base ?? null;
}

/** True when `path` is the downloads directory or lies inside it. */
function insideDownloads(path: string): boolean {
  const root = resolve(DOWNLOADS_DIR);
  const target = resolve(path);
  return target === root || target.startsWith(root.endsWith("/") ? root : `${root}/`);
}

/** Every file produced for this base: the video itself plus sidecars (base.*). */
function filesForBase(base: string): string[] {
  const dir = join(DOWNLOADS_DIR, dirname(base));
  const name = basename(base);
  if (!insideDownloads(dir) || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f === name || f.startsWith(`${name}.`))
    .map((f) => join(dir, f));
}

async function filesFor(videoId: string): Promise<string[]> {
  const files = new Set<string>(filesForBase(videoId)); // legacy flat {id}.* layout
  const base = await outputBaseFor(videoId);
  if (base && base !== videoId) for (const f of filesForBase(base)) files.add(f);
  for (const baseDir of new Set([dirname(videoId), ...(base ? [dirname(base)] : [])])) {
    const manifest = join(DOWNLOADS_DIR, baseDir, `${videoId}${DOWNLOAD_MANIFEST_SUFFIX}`);
    if (insideDownloads(dirname(manifest)) && existsSync(manifest)) files.add(manifest);
  }
  return [...files];
}

async function unlinkFiles(videoId: string) {
  for (const f of await filesFor(videoId)) {
    try { unlinkSync(f); } catch {}
  }
  pruneEmptyDirs(await outputBaseFor(videoId));
}

/** Remove now-empty template subdirectories, walking up to the downloads root. */
function pruneEmptyDirs(base: string | null) {
  if (!base) return;
  const root = resolve(DOWNLOADS_DIR);
  let dir = resolve(DOWNLOADS_DIR, dirname(base));
  while (dir !== root && dir.startsWith(root + "/")) {
    try {
      if (readdirSync(dir).length > 0) break;
      rmdirSync(dir);
    } catch {
      break;
    }
    dir = dirname(dir);
  }
}

// ---------- subtitles ----------

export interface SubtitleFile {
  lang: string;
  path: string;
  ext: "vtt" | "srt";
}

interface SubtitleFetchOptions {
  manual: boolean;
  automatic: boolean;
}

/** Subtitle sidecars already on disk for this video (one entry per language). */
export async function listSubtitleFiles(videoId: string): Promise<SubtitleFile[]> {
  const bases = new Set<string>([videoId]);
  const stored = await outputBaseFor(videoId);
  if (stored) bases.add(stored);
  const byLang = new Map<string, SubtitleFile>();
  for (const base of bases) {
    const name = basename(base);
    for (const file of filesForBase(base)) {
      const m = basename(file).slice(name.length).match(/^\.([A-Za-z0-9_-]+)\.(vtt|srt)$/);
      if (!m) continue;
      const entry: SubtitleFile = { lang: m[1], path: file, ext: m[2] as "vtt" | "srt" };
      const current = byLang.get(entry.lang);
      // Browsers only play WebVTT natively, so a .vtt beats a .srt duplicate.
      if (!current || (current.ext === "srt" && entry.ext === "vtt")) byLang.set(entry.lang, entry);
    }
  }
  return [...byLang.values()].sort((a, b) => a.lang.localeCompare(b.lang));
}

/**
 * Fetch updated subtitles without redownloading video media. --skip-download
 * writes newly available manual/automatic sidecars next to the existing file.
 */
export async function fetchSubtitleSidecars(userId: number, videoId: string, langs: string, options: SubtitleFetchOptions): Promise<{ ok: boolean; rateLimited: boolean }> {
  const base = await outputBaseFor(videoId) ?? videoId;
  if (!insideDownloads(dirname(join(DOWNLOADS_DIR, base)))) return { ok: false, rateLimited: false };
  mkdirSync(dirname(join(DOWNLOADS_DIR, base)), { recursive: true });
  const args = [
    `https://www.youtube.com/watch?v=${videoId}`,
    "--no-playlist",
    "--no-warnings",
    "--skip-download",
    "-o", join(DOWNLOADS_DIR, `${base}.%(ext)s`),
  ];
  if (options.manual) args.push("--write-subs");
  if (options.automatic) args.push("--write-auto-subs");
  if (langs.trim()) args.push("--sub-langs", langs.trim());
  if (downloadCookiesConfigured(userId)) args.push("--cookies", downloadCookiesFile(userId));
  try {
    const stderrTail: string[] = [];
    const proc = Bun.spawn([YTDLP, ...args], { stdout: "ignore", stderr: "pipe" });
    const timer = setTimeout(() => { try { proc.kill(); } catch {} }, 60_000);
    await readLines(proc.stderr as ReadableStream<Uint8Array>, (line) => {
      if (!line.trim()) return;
      stderrTail.push(line.trim());
      if (stderrTail.length > 4) stderrTail.shift();
    }).catch(() => {});
    const code = await proc.exited;
    recordYtdlpRun(code, stderrTail.join("\n"));
    clearTimeout(timer);
    if (code !== 0) {
      log.warn("downloads.subtitles_skipped", {
        videoId,
        langs,
        error: stderrTail.at(-1) ?? `yt-dlp exited with code ${code}`,
      });
    }
    return { ok: code === 0, rateLimited: /429|too many requests|rate.?limit/i.test(stderrTail.join(" ")) };
  } catch (e) {
    log.warn("downloads.subtitles_skipped", { videoId, langs, error: e instanceof Error ? e.message : String(e) });
    return { ok: false, rateLimited: /429|too many requests|rate.?limit/i.test(e instanceof Error ? e.message : String(e)) };
  }
}

/** Naive SRT → WebVTT conversion, enough for <track> playback. */
export function srtToVtt(srt: string): string {
  return "WEBVTT\n\n" + srt
    .replace(/\r/g, "")
    .replace(/^\d+\n(?=\d{2}:)/gm, "")
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
}

// ---------- public queue operations ----------

async function claimDownload(userId: number, videoId: string, source: "manual" | "scheduled" | "feed", automationRuleId?: number | null) {
  await database.prepare(`
    INSERT INTO download_owners (user_id, video_id, source, automation_rule_id, created_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id, video_id) DO UPDATE SET
      source=excluded.source,
      automation_rule_id=excluded.automation_rule_id,
      created_at=excluded.created_at
  `).run(userId, videoId, source, source === "feed" ? automationRuleId ?? null : null);
}

export async function enqueueDownload(userId: number, videoId: string, source: "manual" | "scheduled" | "feed", priority = false, reviveDeleted = false, context: { playlistTitle?: string | null; downloadQuality?: DownloadQuality | null; notify?: boolean; automationRuleId?: number | null } = {}): Promise<boolean> {
  if (source !== "manual") {
    // Re-check at the queue boundary as classification may have changed since
    // the scheduler selected its candidates.
    const video = await database.prepare("SELECT is_short FROM videos WHERE video_id=? AND is_private=0 AND is_unavailable=0").get(videoId) as { is_short: number | null } | null;
    if (!video || !shouldAutoDownloadVideo(video.is_short, (await dlSettings(userId)).download_shorts === 1)) return false;
  }
  const row = await database.prepare("SELECT status, path, requested_quality FROM downloads WHERE video_id = ?").get(videoId) as { status: string; path: string | null; requested_quality: DownloadQuality | null } | null;
  if (row) {
    await claimDownload(userId, videoId, source, context.automationRuleId);
    if (row.status === "downloading") return false;
    if (row.status === "done" && row.path && existsSync(row.path)) return false;
    if (row.status === "queued" && context.downloadQuality !== undefined) {
      await database.prepare("UPDATE downloads SET requested_quality = ?, playlist_title = COALESCE(?, playlist_title), requested_by_user_id = ? WHERE video_id = ? AND status = 'queued'")
        .run(context.downloadQuality, context.playlistTitle ?? null, userId, videoId);
      return false;
    }
    // Auto policies never resurrect rows they've already handled (incl. the
    // 'deleted' removal tombstone); a manual request always re-queues, and the
    // scheduled policy may revive a tombstone when the user re-queued the video
    // after the file was removed (reviveDeleted).
    if (source !== "manual" && !(reviveDeleted && row.status === "deleted")) return false;
    const requestedQuality = context.downloadQuality !== undefined
      ? context.downloadQuality
      : row.status === "error" ? row.requested_quality : null;
    await database.prepare("UPDATE downloads SET status = 'queued', source = ?, priority = ?, playlist_title = ?, requested_quality = ?, automation_rule_id = ?, requested_by_user_id = ?, error = NULL, attempts = 0, created_at = datetime('now'), worker_id = NULL, worker_heartbeat_at_ms = NULL WHERE video_id = ?")
      .run(source, priority ? 1 : 0, context.playlistTitle ?? null, requestedQuality, source === "feed" ? context.automationRuleId ?? null : null, userId, videoId);
    if (context.notify !== false) notifyDownloadChanged(videoId);
    return true;
  }
  const exists = await database.prepare("SELECT 1 FROM videos WHERE video_id = ? AND is_private = 0 AND is_unavailable = 0").get(videoId);
  if (!exists) return false;
  await database.prepare("INSERT INTO downloads (video_id, status, source, priority, playlist_title, requested_quality, automation_rule_id, requested_by_user_id) VALUES (?, 'queued', ?, ?, ?, ?, ?, ?)").run(videoId, source, priority ? 1 : 0, context.playlistTitle ?? null, context.downloadQuality ?? null, source === "feed" ? context.automationRuleId ?? null : null, userId);
  await claimDownload(userId, videoId, source, context.automationRuleId);
  if (context.notify !== false) notifyDownloadChanged(videoId);
  return true;
}

export async function enqueuePlaylistDownloads(
  userId: number,
  videoIds: string[],
  playlistTitle: string,
  options: { protectPlaylistId?: number; protectFollowedPlaylistId?: string; downloadQuality?: DownloadQuality | null; preserveErrors?: boolean } = {},
) {
  let queued = 0;
  const existingDownload = database.prepare("SELECT status FROM downloads WHERE video_id = ?");
  for (const videoId of videoIds) {
    const existing = await existingDownload.get(videoId) as { status: string } | null;
    const owned = await database.prepare("SELECT 1 FROM download_owners WHERE user_id=? AND video_id=?").get(userId, videoId);
    const alreadyHandled = existing?.status === "queued" || existing?.status === "downloading" || existing?.status === "done"
      || (options.preserveErrors && existing?.status === "error");
    if (!(owned && alreadyHandled)) {
      if (await enqueueDownload(userId, videoId, "manual", false, false, { playlistTitle, downloadQuality: options.downloadQuality, notify: false })) queued++;
    } else if (existing?.status === "queued" && options.downloadQuality !== undefined) {
      await database.prepare("UPDATE downloads SET requested_quality = ?, playlist_title = ?, requested_by_user_id = ? WHERE video_id = ? AND status = 'queued'")
        .run(options.downloadQuality, playlistTitle, userId, videoId);
    }
    if (options.protectPlaylistId && await database.prepare("SELECT 1 FROM download_owners WHERE user_id=? AND video_id=?").get(userId, videoId)) {
      await database.prepare("INSERT INTO user_playlist_download_protections (playlist_id, video_id) VALUES (?, ?) ON CONFLICT (playlist_id, video_id) DO NOTHING")
        .run(options.protectPlaylistId, videoId);
    }
    if (options.protectFollowedPlaylistId && await database.prepare("SELECT 1 FROM download_owners WHERE user_id=? AND video_id=?").get(userId, videoId)) {
      await database.prepare("INSERT INTO followed_playlist_download_protections (user_id, playlist_id, video_id) VALUES (?, ?, ?) ON CONFLICT (user_id, playlist_id, video_id) DO NOTHING")
        .run(userId, options.protectFollowedPlaylistId, videoId);
    }
  }
  if (queued > 0) {
    publishAppEvent("downloads");
    kickDownloader();
  }
  return { queued, skipped: videoIds.length - queued, total: videoIds.length };
}

export async function syncFollowedPlaylistOfflinePolicy(userId: number, playlistId: string) {
  const playlist = await database.prepare(`
    SELECT followed.playlist_id, catalog.title, followed.offline_policy, followed.download_quality, user.is_child
    FROM user_followed_playlists followed
    JOIN channel_playlists catalog ON catalog.playlist_id=followed.playlist_id
    JOIN users user ON user.id=followed.user_id
    WHERE followed.user_id=? AND followed.playlist_id=?
  `).get(userId, playlistId) as { playlist_id: string; title: string; offline_policy: "none" | "download" | "keep"; download_quality: DownloadQuality | null; is_child: number } | null;
  if (!playlist) return { queued: 0, skipped: 0, total: 0 };
  if (playlist.offline_policy !== "keep" || playlist.is_child === 1) {
    await database.prepare("DELETE FROM followed_playlist_download_protections WHERE user_id=? AND playlist_id=?").run(userId, playlistId);
  }
  if (playlist.is_child === 1 || playlist.offline_policy === "none" || !await profileDownloadsEnabled(userId)) {
    return { queued: 0, skipped: 0, total: 0 };
  }
  const rows = await database.prepare(`
    SELECT v.video_id FROM channel_playlist_videos membership
    JOIN videos v ON v.video_id=membership.video_id
    WHERE membership.playlist_id=? AND v.is_private=0 AND v.is_unavailable=0
      AND v.live_status NOT IN ('live', 'upcoming')
    ORDER BY membership.position, membership.video_id
  `).all(playlistId) as { video_id: string }[];
  return enqueuePlaylistDownloads(userId, rows.map((row) => row.video_id), playlist.title, {
    protectFollowedPlaylistId: playlist.offline_policy === "keep" ? playlistId : undefined,
    downloadQuality: playlist.download_quality,
    preserveErrors: true,
  });
}

export async function syncUserPlaylistOfflinePolicy(userId: number, playlistId: number) {
  const playlist = await database.prepare(`
    SELECT playlist.id, playlist.name, playlist.offline_policy, playlist.download_quality, user.is_child
    FROM user_playlists playlist JOIN users user ON user.id=playlist.user_id
    WHERE playlist.id=? AND playlist.user_id=?
  `).get(playlistId, userId) as { id: number; name: string; offline_policy: "none" | "download" | "keep"; download_quality: DownloadQuality | null; is_child: number } | null;
  if (!playlist) return { queued: 0, skipped: 0, total: 0 };
  if (playlist.offline_policy !== "keep" || playlist.is_child === 1) {
    await database.prepare("DELETE FROM user_playlist_download_protections WHERE playlist_id=?").run(playlist.id);
  }
  if (playlist.is_child === 1 || playlist.offline_policy === "none" || !await profileDownloadsEnabled(userId)) {
    return { queued: 0, skipped: 0, total: 0 };
  }
  const rows = await database.prepare(`
    SELECT v.video_id FROM user_playlist_videos upv
    JOIN videos v ON v.video_id=upv.video_id
    WHERE upv.playlist_id=? AND v.is_private=0 AND v.is_unavailable=0
      AND v.live_status NOT IN ('live', 'upcoming')
    ORDER BY upv.position, upv.video_id
  `).all(playlist.id) as { video_id: string }[];
  return enqueuePlaylistDownloads(userId, rows.map((row) => row.video_id), playlist.name, {
    protectPlaylistId: playlist.offline_policy === "keep" ? playlist.id : undefined,
    downloadQuality: playlist.download_quality,
    preserveErrors: true,
  });
}

/**
 * The viewer is waiting for this file: queue it with top priority, shove the
 * currently running job back into the queue (its .part files survive, so it
 * resumes later) and start immediately instead of on the next tick.
 */
export async function prioritizeDownload(userId: number, videoId: string): Promise<boolean> {
  const queued = await enqueueDownload(userId, videoId, "manual", true);
  const row = await database.prepare("SELECT status FROM downloads WHERE video_id = ?").get(videoId) as { status: string } | null;
  if (!row || (row.status !== "queued" && row.status !== "downloading")) return queued;
  await database.prepare("UPDATE downloads SET priority = 1 WHERE video_id = ?").run(videoId);
  notifyDownloadChanged(videoId);
  if (active && active.videoId !== videoId) {
    active.preempted = true;
    try { active.proc.kill(); } catch {}
  }
  // Kick the loop so the wait is seconds, not a whole tick interval.
  kickDownloader();
  return true;
}

// Removal keeps a 'deleted' tombstone row so the auto policies never bring the
// video back — from the user's perspective it was rejected, not merely purged.
export async function removeDownload(userId: number, videoId: string, options: { withdrawQueue?: boolean } = {}) {
  // Withdraw the request only when the scheduled tick would otherwise download
  // it again; with scheduled downloads off the user's schedule is worth keeping.
  const withdrawQueue = options.withdrawQueue === true && await scheduledDownloadsActive(userId);
  const result = await database.transaction(async () => {
    await database.prepare("DELETE FROM download_owners WHERE user_id=? AND video_id=?").run(userId, videoId);
    // Only the explicit Remove route withdraws the request: a still-queued video
    // would make the scheduled tick download it again. Cancel-all, profile
    // deletion and retention leave the user's queue alone.
    if (withdrawQueue) await database.prepare("UPDATE user_videos SET status='inbox', bucket=NULL, queued_at=NULL, show_from=NULL WHERE user_id=? AND video_id=? AND status='queued'").run(userId, videoId);
    const remaining = await database.prepare("SELECT user_id FROM download_owners WHERE video_id=? ORDER BY created_at,user_id LIMIT 1").get<{ user_id: number }>(videoId);
    if (remaining) {
      await database.prepare("UPDATE downloads SET requested_by_user_id=? WHERE video_id=? AND requested_by_user_id=?").run(remaining.user_id, videoId, userId);
      return { deleted: false, existed: true, previousStatus: null as string | null, previousHeartbeatAt: null as number | null };
    }
    const suffix = databaseConfig.engine === "postgres" ? " FOR UPDATE" : "";
    const before = await database.prepare(`SELECT status, worker_heartbeat_at_ms FROM downloads WHERE video_id=?${suffix}`).get<{ status: string; worker_heartbeat_at_ms: number | null }>(videoId);
    await database.prepare("UPDATE downloads SET status = 'deleted', path = NULL, size_bytes = NULL, error = NULL, priority = 0, progress_percent = NULL, progress_total_bytes = NULL, progress_speed = NULL, worker_id = NULL, worker_heartbeat_at_ms = NULL WHERE video_id = ?").run(videoId);
    return { deleted: true, existed: before != null, previousStatus: before?.status ?? null, previousHeartbeatAt: before?.worker_heartbeat_at_ms == null ? null : Number(before.worker_heartbeat_at_ms) };
  })();
  if (!result.existed) return; // never a download: nothing of ours to unlink
  if (!result.deleted) {
    notifyDownloadChanged(videoId);
    return;
  }
  if (active?.videoId === videoId) {
    active.cancelled = true;
    try { active.proc.kill(); } catch {}
  }
  // A download may be owned by the worker replica. Do not unlink underneath a
  // remote yt-dlp process; it observes the tombstone and removes its output.
  const remoteWorkerFresh = result.previousStatus === "downloading"
    && active?.videoId !== videoId
    && result.previousHeartbeatAt != null
    && result.previousHeartbeatAt >= Date.now() - WORKER_STALE_AFTER_MS;
  if (!remoteWorkerFresh) {
    await unlinkFiles(videoId);
  } else {
    // If the remote process disappears immediately after its last heartbeat,
    // no watcher remains to clean partial output. Recheck after the ownership
    // timeout; unlinking is idempotent if the live worker already handled it.
    const cleanupTimer = setTimeout(() => {
      database.prepare("SELECT 1 AS deleted FROM downloads WHERE video_id=? AND status='deleted'").get(videoId)
        .then((deleted) => deleted ? unlinkFiles(videoId) : undefined)
        .catch((error) => log.warn("downloads.cancel_cleanup_failed", { videoId, error: error instanceof Error ? error.message : String(error) }));
    }, WORKER_STALE_AFTER_MS + 1_000);
    cleanupTimer.unref?.();
  }
  notifyDownloadChanged(videoId);
}

/** Stop every unfinished job without touching completed downloads. Deleted
 * tombstones keep automatic rules from immediately recreating the queue. */
export async function cancelAllPendingDownloads(userId: number): Promise<number> {
  const rows = await database.prepare(`
    SELECT d.video_id FROM downloads d
    JOIN download_owners owner ON owner.video_id=d.video_id
    WHERE owner.user_id=? AND d.status IN ('queued', 'downloading', 'error')
  `).all(userId) as { video_id: string }[];
  if (rows.length === 0) return 0;
  for (const { video_id } of rows) await removeDownload(userId, video_id);
  publishAppEvent("downloads");
  log.info("downloads.queue_cancelled", { count: rows.length });
  return rows.length;
}

/**
 * A profile rejected (archived) the video: an in-flight auto download (feed /
 * scheduled) is pointless unless some other profile still waits for it. Manual
 * requests and finished files are left alone — retention handles those.
 */
export async function cancelAutoDownloadIfUnwanted(userId: number, videoId: string) {
  const row = await database.prepare("SELECT d.status, owner.source FROM downloads d JOIN download_owners owner ON owner.video_id=d.video_id WHERE d.video_id=? AND owner.user_id=?").get(videoId, userId) as { status: string; source: string } | null;
  if (!row || row.source === "manual") return;
  if (row.status !== "queued" && row.status !== "downloading") return;
  const stillWanted = await database.prepare("SELECT 1 FROM user_videos uv WHERE uv.user_id=? AND uv.video_id=? AND uv.status='queued' AND COALESCE(uv.watched,0)=0").get(userId, videoId);
  if (stillWanted) return;
  await removeDownload(userId, videoId);
  log.info("downloads.cancelled_after_reject", { videoId, source: row.source });
}

export async function setDownloadPinned(userId: number, videoId: string, pinned: boolean): Promise<boolean> {
  const r = await database.prepare("UPDATE download_owners SET pinned = ? WHERE user_id=? AND video_id = ?").run(pinned ? 1 : 0, userId, videoId);
  if (r.changes > 0) notifyDownloadChanged(videoId);
  return r.changes > 0;
}

export async function listDownloads(userId: number, includeAllProfiles = false) {
  const rows = await database.prepare(`
    SELECT d.video_id, d.status, owner.source, d.quality, d.size_bytes, d.error, d.attempts, owner.pinned,
           owner.created_at, d.finished_at, owner.automation_rule_id, dr.name AS automation_rule_name,
           owner.user_id, u.name AS profile_name, u.avatar_color AS profile_color,
           ${videoTitleSql(userId)} AS title, v.thumbnail, v.duration, v.is_short, v.published_at,
           c.channel_id, COALESCE(c.custom_title, c.title) AS channel_title
    FROM downloads d
    JOIN download_owners owner ON owner.video_id=d.video_id
    JOIN users u ON u.id=owner.user_id
    JOIN videos v ON v.video_id = d.video_id
    JOIN channels c ON c.channel_id = v.channel_id
    LEFT JOIN download_rules dr ON dr.id = owner.automation_rule_id AND dr.user_id=owner.user_id
    WHERE d.status != 'deleted' AND (?=1 OR owner.user_id=?)
    ORDER BY CASE d.status WHEN 'downloading' THEN 0 WHEN 'queued' THEN 1 WHEN 'error' THEN 2 ELSE 3 END,
             COALESCE(d.finished_at, d.created_at) DESC
  `).all(includeAllProfiles ? 1 : 0, userId) as any[];
  const personalMemberships = await database.prepare(`
    SELECT owner.user_id, owner.video_id, playlist.id, playlist.name, playlist.icon,
           CASE WHEN protection.video_id IS NULL THEN 0 ELSE 1 END AS protects_download
    FROM download_owners owner
    JOIN user_playlist_videos membership ON membership.video_id=owner.video_id
    JOIN user_playlists playlist ON playlist.id=membership.playlist_id AND playlist.user_id=owner.user_id
    LEFT JOIN user_playlist_download_protections protection
      ON protection.playlist_id=playlist.id AND protection.video_id=owner.video_id
    WHERE (?=1 OR owner.user_id=? )
    ORDER BY playlist.sort_order, playlist.name
  `).all(includeAllProfiles ? 1 : 0, userId) as Array<{ user_id: number; video_id: string; id: number; name: string; icon: string; protects_download: number }>;
  const followedMemberships = await database.prepare(`
    SELECT owner.user_id, owner.video_id, playlist.playlist_id AS id, playlist.title AS name, 'ListMusic' AS icon,
           CASE WHEN protection.video_id IS NULL THEN 0 ELSE 1 END AS protects_download
    FROM download_owners owner
    JOIN channel_playlist_videos membership ON membership.video_id=owner.video_id
    JOIN user_followed_playlists followed ON followed.playlist_id=membership.playlist_id AND followed.user_id=owner.user_id
    JOIN channel_playlists playlist ON playlist.playlist_id=followed.playlist_id
    LEFT JOIN followed_playlist_download_protections protection
      ON protection.user_id=owner.user_id AND protection.playlist_id=followed.playlist_id AND protection.video_id=owner.video_id
    WHERE (?=1 OR owner.user_id=?)
    ORDER BY playlist.title
  `).all(includeAllProfiles ? 1 : 0, userId) as Array<{ user_id: number; video_id: string; id: string; name: string; icon: string; protects_download: number }>;
  const memberships = [...personalMemberships, ...followedMemberships];
  const byOwner = new Map<string, typeof memberships>();
  for (const membership of memberships) {
    const key = `${membership.user_id}:${membership.video_id}`;
    const list = byOwner.get(key) ?? [];
    list.push(membership);
    byOwner.set(key, list);
  }
  return rows.map((row) => {
    const playlists = (byOwner.get(`${row.user_id}:${row.video_id}`) ?? [])
      .map(({ id, name, icon, protects_download }) => ({ id, name, icon, protects_download }));
    return { ...row, playlists, playlist_protected: playlists.some((playlist) => playlist.protects_download === 1) ? 1 : 0 };
  });
}

export async function downloadStats(userId: number, includeAllProfiles = false) {
  const row = await database.prepare(`
    SELECT COUNT(*) AS files, COALESCE(SUM(size_bytes),0) AS bytes FROM (
      SELECT DISTINCT d.video_id, d.size_bytes
      FROM downloads d JOIN download_owners owner ON owner.video_id=d.video_id
      WHERE d.status='done' AND (?=1 OR owner.user_id=?)
    ) scoped_downloads
  `).get(includeAllProfiles ? 1 : 0, userId) as { files: number; bytes: number };
  const queued = (await database.prepare("SELECT COUNT(DISTINCT d.video_id) AS n FROM downloads d JOIN download_owners owner ON owner.video_id=d.video_id WHERE d.status IN ('queued','downloading') AND (?=1 OR owner.user_id=?)").get(includeAllProfiles ? 1 : 0, userId) as { n: number }).n;
  const s = await dlSettings(userId);
  return { files: row.files, bytes: row.bytes, queued, cap_bytes: s.max_storage_gb * 1024 ** 3 };
}

export async function downloadStatusSummary(userId: number) {
  const row = await database.prepare(`
    SELECT
      SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) AS queued,
      SUM(CASE WHEN status = 'downloading' THEN 1 ELSE 0 END) AS downloading,
      SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors
    FROM downloads d JOIN download_owners owner ON owner.video_id=d.video_id
    WHERE owner.user_id=?
  `).get(userId) as { queued: number | string | null; downloading: number | string | null; completed: number | string | null; errors: number | string | null };
  return {
    queued: Number(row.queued ?? 0),
    downloading: Number(row.downloading ?? 0),
    completed: Number(row.completed ?? 0),
    errors: Number(row.errors ?? 0),
  };
}

export async function getDownload(userId: number, videoId: string) {
  return await database.prepare("SELECT d.video_id, d.status, d.quality, d.path, d.size_bytes, d.error, owner.pinned FROM downloads d JOIN download_owners owner ON owner.video_id=d.video_id WHERE owner.user_id=? AND d.video_id=? AND d.status!='deleted'")
    .get(userId, videoId) as { video_id: string; status: string; quality: string | null; path: string | null; size_bytes: number | null; error: string | null; pinned: number } | null;
}

/** Reset only the active profile's download ownership and preferences. Shared
 * files survive while another profile still owns them. */
export async function resetDownloadsState(userId: number) {
  const rows = await database.prepare("SELECT video_id FROM download_owners WHERE user_id=?").all(userId) as { video_id: string }[];
  for (const { video_id } of rows) await removeDownload(userId, video_id);
  await database.prepare("DELETE FROM download_rules WHERE user_id=?").run(userId);
  await database.prepare("DELETE FROM download_settings WHERE user_id=?").run(userId);
  publishAppEvent("downloads");
}

// ---------- renaming to a new output template ----------

interface RenamePlan { videoId: string; path: string; oldBase: string; newBase: string }

let renamingDownloads = false;

/** The base of a finished download, derived from its media file so rows moved
 * by manifest recovery are renamed from where the file really is. */
function currentBase(path: string): string | null {
  const rel = relative(resolve(DOWNLOADS_DIR), resolve(path));
  if (!rel || rel.startsWith("..") || resolve(rel) === rel) return null;
  const ext = extname(rel);
  return ext ? rel.slice(0, -ext.length) : rel;
}

async function renamePlans(template: string): Promise<RenamePlan[]> {
  const rows = await database.prepare("SELECT video_id, path FROM downloads WHERE status='done' AND path IS NOT NULL").all() as { video_id: string; path: string }[];
  const plans: RenamePlan[] = [];
  for (const row of rows) {
    const oldBase = currentBase(row.path);
    if (!oldBase || !existsSync(row.path)) continue;
    const newBase = await renderOutputTemplate(row.video_id, template);
    if (newBase !== oldBase) plans.push({ videoId: row.video_id, path: row.path, oldBase, newBase });
  }
  return plans;
}

/** How many finished downloads would get a different name under `template`. */
export async function previewDownloadRename(template: string): Promise<{ changes: number }> {
  return { changes: (await renamePlans(template)).length };
}

function moveDownloadFiles(plan: RenamePlan): string {
  const oldName = basename(plan.oldBase);
  const moves = filesForBase(plan.oldBase).map((from) => ({ from, to: join(DOWNLOADS_DIR, `${plan.newBase}${basename(from).slice(oldName.length)}`) }));
  const media = moves.find(({ from }) => resolve(from) === resolve(plan.path));
  if (!media) throw new Error("media file missing");
  if (moves.some(({ from, to }) => existsSync(to) && resolve(to).toLowerCase() !== resolve(from).toLowerCase())) throw new Error("target file already exists");
  mkdirSync(dirname(join(DOWNLOADS_DIR, plan.newBase)), { recursive: true });
  const done: typeof moves = [];
  try {
    for (const move of moves) { renameSync(move.from, move.to); done.push(move); }
  } catch (error) {
    for (const move of done.reverse()) { try { renameSync(move.to, move.from); } catch {} }
    pruneEmptyDirs(plan.newBase);
    throw error;
  }
  return media.to;
}

/**
 * Move every finished download (video and base.* sidecars) to the name the
 * given output template produces. A download whose target already exists is
 * left untouched and reported as failed.
 */
export async function renameDownloadsToTemplate(template: string): Promise<{ renamed: number; failed: number }> {
  if (renamingDownloads) throw new Error("rename already running");
  const release = beginMutation();
  if (!release) throw new Error("maintenance active");
  renamingDownloads = true;
  let renamed = 0;
  let failed = 0;
  try {
    for (const plan of await renamePlans(template)) {
      let newPath: string;
      try { newPath = moveDownloadFiles(plan); } catch (error) {
        failed++;
        log.warn("downloads.rename_failed", { videoId: plan.videoId, error: error instanceof Error ? error.message : String(error) });
        continue;
      }
      const updated = await database.prepare("UPDATE downloads SET path=?, output_base=? WHERE video_id=? AND status='done' AND path=?")
        .run(newPath, plan.newBase, plan.videoId, plan.path);
      if (updated.changes === 0) {
        // The row changed underneath (removed meanwhile): put the files back.
        try { moveDownloadFiles({ videoId: plan.videoId, path: newPath, oldBase: plan.newBase, newBase: plan.oldBase }); } catch {}
        failed++;
        continue;
      }
      try { writeDownloadManifest(plan.videoId, newPath, statSync(newPath).size); } catch (e) {
        log.warn("downloads.manifest_failed", { videoId: plan.videoId, error: e instanceof Error ? e.message : String(e) });
      }
      const legacyManifest = join(DOWNLOADS_DIR, dirname(plan.oldBase), `${plan.videoId}${DOWNLOAD_MANIFEST_SUFFIX}`);
      if (existsSync(legacyManifest)) try { unlinkSync(legacyManifest); } catch {}
      mobilePlayback.relocate(plan.path, newPath);
      pruneEmptyDirs(plan.oldBase);
      renamed++;
      notifyDownloadChanged(plan.videoId);
    }
  } finally {
    renamingDownloads = false;
    release();
  }
  log.info("downloads.renamed_to_template", { renamed, failed });
  return { renamed, failed };
}

// ---------- removed-download marks ----------

// A 'deleted' row keeps automation from downloading the video again. A profile
// may clear marks that no other profile still holds.
const FORGETTABLE_WHERE = "d.status='deleted' AND NOT EXISTS (SELECT 1 FROM download_owners other WHERE other.video_id=d.video_id AND other.user_id<>?)";

export async function listRemovedDownloads(userId: number) {
  return await database.prepare(`
    SELECT d.video_id, d.finished_at, ${videoTitleSql(userId)} AS title, v.thumbnail, v.duration, v.is_short,
           c.channel_id, COALESCE(c.custom_title, c.title) AS channel_title
    FROM downloads d
    JOIN videos v ON v.video_id=d.video_id
    JOIN channels c ON c.channel_id=v.channel_id
    WHERE ${FORGETTABLE_WHERE}
    ORDER BY COALESCE(d.finished_at, d.created_at) DESC
  `).all(userId) as { video_id: string; finished_at: string | null; title: string; thumbnail: string; duration: string | null; is_short: number | null; channel_id: string; channel_title: string }[];
}

/** Clear removed marks so automation rules may download the videos again.
 * Without `videoIds` every mark the profile may clear is forgotten. */
export async function forgetRemovedDownloads(userId: number, videoIds?: string[]): Promise<number> {
  const ids = videoIds ?? (await listRemovedDownloads(userId)).map((row) => row.video_id);
  const forgotten = await database.transaction(async () => {
    let count = 0;
    for (const videoId of ids) {
      const eligible = await database.prepare(`SELECT 1 AS ok FROM downloads d WHERE d.video_id=? AND ${FORGETTABLE_WHERE}`).get(videoId, userId);
      if (!eligible) continue;
      await database.prepare("DELETE FROM download_owners WHERE video_id=?").run(videoId);
      count += (await database.prepare("DELETE FROM downloads WHERE video_id=? AND status='deleted'").run(videoId)).changes;
    }
    return count;
  })();
  if (forgotten > 0) {
    publishAppEvent("downloads");
    kickDownloader();
  }
  return forgotten;
}

// ---------- auto-enqueue policies ----------

function parseDurationSeconds(duration: string | null): number | null {
  if (!duration) return null;
  const parts = duration.trim().split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  const values = parts.map(Number);
  if (values.some((value) => !Number.isInteger(value) || value < 0)) return null;
  // A duration such as 99:10 is valid (99 minutes), while middle segments of
  // hour-based durations must still be conventional minutes/seconds. Seconds
  // are always conventional.
  if (values.at(-1)! >= 60 || (values.length === 3 && values[1] >= 60)) return null;
  return values.reduce((total, value) => total * 60 + value, 0);
}

async function autoEnqueue() {
  // A members-only badge can arrive after a feed job was queued. Remove stale
  // automatic jobs (including visible errors) when no following profile would
  // see that upload in its feed. Manual and scheduled intent is untouched.
  const prunedMembersOnly = await database.prepare(`
    UPDATE downloads
    SET status = 'deleted', error = NULL, finished_at = datetime('now')
    WHERE source = 'feed' AND automation_rule_id IS NULL
      AND status IN ('queued', 'error')
      AND video_id IN (
        SELECT v.video_id
        FROM videos v
        WHERE v.members_only = 1
          AND NOT (${autoDownloadFollowerExistsSql("v")})
      )
  `).run();
  if (prunedMembersOnly.changes > 0) {
    log.info("downloads.members_only_pruned", { count: prunedMembersOnly.changes });
    publishAppEvent("downloads");
  }

  const users = await database.prepare("SELECT id FROM users").all() as { id: number }[];
  for (const user of users) {
    await enqueueScheduledDownloadsForUser(user.id, (userId, videoId) => enqueueDownload(userId, videoId, "scheduled", false, true));
    if (await profileDownloadsEnabled(user.id)) {
      const playlists = await database.prepare(`
        SELECT playlist.id FROM user_playlists playlist
        WHERE playlist.user_id=? AND playlist.offline_policy!='none'
          AND EXISTS (
            SELECT 1 FROM user_playlist_videos membership
            LEFT JOIN downloads download ON download.video_id=membership.video_id
            LEFT JOIN download_owners owner ON owner.video_id=membership.video_id AND owner.user_id=playlist.user_id
            LEFT JOIN user_playlist_download_protections protection
              ON protection.playlist_id=playlist.id AND protection.video_id=membership.video_id
            WHERE membership.playlist_id=playlist.id
              AND (owner.video_id IS NULL OR download.status='deleted'
                OR (playlist.offline_policy='keep' AND protection.video_id IS NULL))
          )
      `).all(user.id) as { id: number }[];
      for (const playlist of playlists) await syncUserPlaylistOfflinePolicy(user.id, playlist.id);
      const followedPlaylists = await database.prepare(`
        SELECT followed.playlist_id FROM user_followed_playlists followed
        WHERE followed.user_id=? AND followed.offline_policy!='none'
          AND EXISTS (
            SELECT 1 FROM channel_playlist_videos membership
            LEFT JOIN downloads download ON download.video_id=membership.video_id
            LEFT JOIN download_owners owner ON owner.video_id=membership.video_id AND owner.user_id=followed.user_id
            LEFT JOIN followed_playlist_download_protections protection
              ON protection.user_id=followed.user_id AND protection.playlist_id=followed.playlist_id AND protection.video_id=membership.video_id
            WHERE membership.playlist_id=followed.playlist_id
              AND (owner.video_id IS NULL OR download.status='deleted'
                OR (followed.offline_policy='keep' AND protection.video_id IS NULL))
          )
      `).all(user.id) as { playlist_id: string }[];
      for (const playlist of followedPlaylists) await syncFollowedPlaylistOfflinePolicy(user.id, playlist.playlist_id);
    }
  }

  for (const candidate of await automaticDownloadCandidates(50)) {
    if (!await profileDownloadsEnabled(candidate.user_id)) continue;
    await enqueueDownload(candidate.user_id, candidate.video_id, "feed", false, false, { automationRuleId: candidate.rule_id });
  }
}

async function retryErrors() {
  await database.prepare(`
    UPDATE downloads SET status = 'queued'
    WHERE status = 'error' AND attempts < ?
      AND COALESCE(started_at, created_at) <= datetime('now', ?)
  `).run(MAX_ATTEMPTS, `-${RETRY_AFTER_MIN} minutes`);
}

// ---------- retention / cleanup ----------

interface CleanupOwnerRow {
  user_id: number;
  video_id: string;
  pinned: number;
  finished_at: string | null;
  status: string | null;
  watched: number;
  liked: number;
  watched_at: string | null;
}

function sqliteTime(value: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isFinite(parsed) ? parsed : null;
}

function ownerProtected(row: CleanupOwnerRow, settings: DlSettings) {
  return row.pinned === 1
    || (row.status === "queued" && row.watched !== 1)
    || (row.liked === 1 && settings.keep_liked === 1);
}

async function physicalDownloadProtected(videoId: string) {
  if (await database.prepare("SELECT 1 FROM user_playlist_download_protections WHERE video_id=? LIMIT 1").get(videoId)) return true;
  if (await database.prepare("SELECT 1 FROM followed_playlist_download_protections WHERE video_id=? LIMIT 1").get(videoId)) return true;
  const owners = await database.prepare(`
    SELECT owner.user_id, owner.video_id, owner.pinned, d.finished_at,
           uv.status, COALESCE(uv.watched, 0) AS watched,
           COALESCE(uv.liked, 0) AS liked, NULL AS watched_at
    FROM download_owners owner
    JOIN downloads d ON d.video_id=owner.video_id
    LEFT JOIN user_videos uv ON uv.user_id=owner.user_id AND uv.video_id=owner.video_id
    WHERE owner.video_id=?
  `).all(videoId) as CleanupOwnerRow[];
  for (const owner of owners) {
    if (ownerProtected(owner, await dlSettings(owner.user_id))) return true;
  }
  return false;
}

// Retention keeps a 'deleted' tombstone so auto policies don't re-download;
// a manual request clears it (see enqueueDownload).
async function tombstone(videoId: string) {
  await unlinkFiles(videoId);
  await database.prepare("UPDATE downloads SET status = 'deleted', path = NULL, size_bytes = NULL WHERE video_id = ?").run(videoId);
  notifyDownloadChanged(videoId);
}

async function cleanup(s: DlSettings) {
  const manifestRecovery = await recoverDownloadsFromDisk(DOWNLOADS_DIR, notifyDownloadChanged);
  if (manifestRecovery.recovered > 0) publishAppEvent("downloads");
  // 1–2. Retention and watched cleanup are profile policies. Remove only that
  // profile's ownership; removeDownload tombstones the physical file only when
  // no other profile still owns it.
  const owners = await database.prepare(`
    SELECT owner.user_id, owner.video_id, owner.pinned, d.finished_at,
           uv.status, COALESCE(uv.watched, 0) AS watched,
           COALESCE(uv.liked, 0) AS liked,
           (SELECT MAX(h.watched_at) FROM history h WHERE h.user_id=owner.user_id AND h.video_id=owner.video_id) AS watched_at
    FROM download_owners owner
    JOIN downloads d ON d.video_id=owner.video_id
    LEFT JOIN user_videos uv ON uv.user_id=owner.user_id AND uv.video_id=owner.video_id
    WHERE d.status='done'
  `).all() as CleanupOwnerRow[];
  const now = Date.now();
  const settingsByUser = new Map<number, DlSettings>();
  for (const owner of owners) {
    if (manifestRecovery.recoveredVideoIds.has(owner.video_id)) continue;
    let profileSettings = settingsByUser.get(owner.user_id);
    if (!profileSettings) {
      profileSettings = await dlSettings(owner.user_id);
      settingsByUser.set(owner.user_id, profileSettings);
    }
    // Keeping downloads is deliberately not part of ownerProtected(): unlike a
    // pin, queued item or protected like, it does not exempt a physical file
    // from the shared storage cap below.
    if (profileSettings.keep_downloads === 1 || ownerProtected(owner, profileSettings)) continue;
    if (await database.prepare(`
      SELECT 1 FROM user_playlist_download_protections protection
      JOIN user_playlists playlist ON playlist.id=protection.playlist_id
      WHERE protection.video_id=? AND playlist.user_id=? LIMIT 1
    `).get(owner.video_id, owner.user_id)) continue;
    if (await database.prepare(`
      SELECT 1 FROM followed_playlist_download_protections
      WHERE video_id=? AND user_id=? LIMIT 1
    `).get(owner.video_id, owner.user_id)) continue;
    const finishedAt = sqliteTime(owner.finished_at);
    const watchedAt = sqliteTime(owner.watched_at) ?? finishedAt;
    const retentionExpired = finishedAt != null && finishedAt <= now - profileSettings.retention_days * 86_400_000;
    const watchedExpired = profileSettings.delete_watched === 1 && owner.watched === 1
      && watchedAt != null && watchedAt <= now - profileSettings.delete_watched_hours * 3_600_000;
    if (!retentionExpired && !watchedExpired) continue;
    await removeDownload(owner.user_id, owner.video_id);
    log.info("downloads.profile_retention_removed", { videoId: owner.video_id, userId: owner.user_id, reason: watchedExpired ? "watched" : "age" });
  }

  // 3. The physical storage cap remains administrator-owned. A file is still
  // protected when any owner pins/schedules it or protects their own like.
  const cap = s.max_storage_gb * 1024 ** 3;
  let total = (await database.prepare("SELECT COALESCE(SUM(size_bytes), 0) AS b FROM downloads WHERE status = 'done'").get() as { b: number }).b;
  if (total > cap) {
    const candidates = await database.prepare(`
      SELECT d.video_id, d.size_bytes FROM downloads d
      WHERE d.status = 'done'
      ORDER BY d.finished_at ASC
    `).all() as { video_id: string; size_bytes: number | null }[];
    for (const row of candidates) {
      if (total <= cap) break;
      if (manifestRecovery.recoveredVideoIds.has(row.video_id)) continue;
      if (await physicalDownloadProtected(row.video_id)) continue;
      await tombstone(row.video_id);
      total -= row.size_bytes ?? 0;
      log.info("downloads.evicted_for_space", { videoId: row.video_id });
    }
  }

  // 4. Rows whose file vanished behind our back.
  const done = await database.prepare("SELECT video_id, path FROM downloads WHERE status = 'done'").all() as { video_id: string; path: string | null }[];
  for (const row of done) {
    if (row.path && existsSync(row.path)) continue;
    await database.prepare("UPDATE downloads SET status = 'deleted', path = NULL, size_bytes = NULL WHERE video_id = ?").run(row.video_id);
    notifyDownloadChanged(row.video_id);
  }

  // Unknown files are user data, not garbage. Only paths tied to a database
  // row may be removed by retention, watched cleanup or the storage cap above.
  pruneAllEmptyDirs(DOWNLOADS_DIR);
}

/** Explicit entry point used by maintenance flows and migration regression
 * tests; the scheduler invokes the same profile-aware cleanup internally. */
export async function cleanupDownloadsNow() {
  await cleanup(await dlSettings());
}

/** Depth-first removal of empty template subdirectories (the root stays). */
function pruneAllEmptyDirs(dir: string, isRoot = true) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) pruneAllEmptyDirs(join(dir, entry.name), false);
  }
  if (!isRoot) {
    try {
      if (readdirSync(dir).length === 0) rmdirSync(dir);
    } catch {}
  }
}

// ---------- the download itself ----------

async function pickNext(): Promise<{ videoId: string; userId: number; settings: DlSettings } | null> {
  const rows = await database.prepare(`
    SELECT d.video_id, d.requested_by_user_id, d.requested_quality FROM downloads d
    JOIN videos v ON v.video_id = d.video_id
    WHERE d.status = 'queued' AND v.is_private = 0 AND v.is_unavailable = 0
    ORDER BY d.priority DESC, CASE d.source WHEN 'manual' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, d.created_at ASC
  `).all() as { video_id: string; requested_by_user_id: number | null; requested_quality: string | null }[];
  const settingsByUser = new Map<number, DlSettings>();
  for (const row of rows) {
    const owners = await database.prepare(`
      SELECT owner.user_id
      FROM download_owners owner
      JOIN download_settings enabled ON enabled.user_id=owner.user_id AND enabled.key='enabled' AND enabled.value='1'
      WHERE owner.video_id=?
      ORDER BY CASE WHEN owner.user_id=? THEN 0 ELSE 1 END, owner.created_at, owner.user_id
    `).all(row.video_id, row.requested_by_user_id) as { user_id: number }[];
    for (const owner of owners) {
      let settings = settingsByUser.get(owner.user_id);
      if (!settings) {
        settings = await dlSettings(owner.user_id);
        settingsByUser.set(owner.user_id, settings);
      }
      if (downloadScheduleAllowsNow(settings)) return {
        videoId: row.video_id,
        userId: owner.user_id,
        settings: { ...settings, quality: resolveDownloadQuality(settings.quality, row.requested_quality) },
      };
    }
  }
  return null;
}

const PROGRESS_RE = /\[download\]\s+([\d.]+)%(?:\s+of\s+~?\s*([\d.]+)(K|M|G)iB)?(?:.*?at\s+(\S+))?/;

function parseBytes(value: string, unit: string): number {
  const mult = unit === "G" ? 1024 ** 3 : unit === "M" ? 1024 ** 2 : 1024;
  return Math.round(Number(value) * mult);
}

async function readLines(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void) {
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of stream) {
    buf += decoder.decode(chunk, { stream: true });
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? "";
    for (const line of lines) onLine(line);
  }
  if (buf) onLine(buf);
}

function kickDownloader(): void {
  // An HTTP-only replica may enqueue durable work, but only the nominated
  // background replica is allowed to consume it.
  if (!downloaderStarted || !backgroundTasksEnabled()) return;
  if (downloaderKickTimer) return;
  downloaderKickTimer = setTimeout(() => {
    downloaderKickTimer = null;
    tick().catch((error) => log.error("downloads.tick_failed", { error: error instanceof Error ? error.message : String(error) }));
  }, 300);
  downloaderKickTimer.unref?.();
}

// Sidecar extensions that must never be mistaken for the downloaded video.
const SIDECAR_EXT = [".part", ".ytdl", ".json", ".nfo", ".vtt", ".srt", ".ass", ".lrc", ".jpg", ".jpeg", ".png", ".webp"];

/** Kodi/Jellyfin-style companion metadata next to the video file. */
async function writeNfoFile(videoId: string, base: string) {
  const row = await database.prepare(`
    SELECT v.title, v.description, v.published_at, v.channel_id,
           COALESCE(c.custom_title, c.title) AS channel_title
    FROM videos v JOIN channels c ON c.channel_id = v.channel_id
    WHERE v.video_id = ?
  `).get(videoId) as { title: string; description: string; published_at: string | null; channel_id: string; channel_title: string } | null;
  if (!row) return;
  const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const date = row.published_at?.slice(0, 10) ?? "";
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<movie>
  <title>${esc(row.title)}</title>
  <plot>${esc(row.description)}</plot>
  <studio>${esc(row.channel_title)}</studio>
  <premiered>${date}</premiered>
  <aired>${date}</aired>
  <uniqueid type="youtube" default="true">${esc(videoId)}</uniqueid>
  <trailer>https://www.youtube.com/watch?v=${esc(videoId)}</trailer>
</movie>
`;
  writeFileSync(join(DOWNLOADS_DIR, `${base}.nfo`), xml);
}

async function runDownload(userId: number, videoId: string, s: DlSettings) {
  const format = downloadFormat(String(s.quality), s.compatible_format === 1, preferredAudioLanguage(userId));
  const base = await renderOutputTemplate(videoId, String(s.output_template));
  mkdirSync(dirname(join(DOWNLOADS_DIR, base)), { recursive: true });
  const baseArgs = [
    `https://www.youtube.com/watch?v=${videoId}`,
    "--no-playlist",
    "--newline",
    "--no-warnings",
    "--no-mtime",
    "--retry-sleep", "http:exp=1:20",
    // Chunked, concurrent range download — defeats YouTube's per-connection
    // throttling so files land in seconds, not near real time.
    "--http-chunk-size", "10M",
    "--concurrent-fragments", "4",
    "-f", format,
    "--merge-output-format", "mp4",
    "-o", join(DOWNLOADS_DIR, `${base}.%(ext)s`),
  ];
  if (s.write_thumbnail === 1) baseArgs.push("--write-thumbnail");
  if (s.embed_metadata === 1) baseArgs.push("--embed-metadata");
  if (s.write_info_json === 1) baseArgs.push("--write-info-json");

  const claimed = await database.prepare("UPDATE downloads SET status = 'downloading', quality = ?, output_base = ?, error = NULL, attempts = attempts + 1, started_at = datetime('now'), progress_percent = 0, progress_total_bytes = NULL, progress_speed = NULL, worker_id = ?, worker_heartbeat_at_ms = ? WHERE video_id = ? AND status = 'queued'")
    .run(s.quality, base, DOWNLOAD_WORKER_ID, Date.now(), videoId);
  if (claimed.changes === 0) return;
  notifyDownloadChanged(videoId);
  log.info("downloads.start", { videoId, quality: s.quality, compatibleFormat: s.compatible_format === 1, base });

  const cookieAttempts = downloadCookieAttempts(downloadCookiesConfigured(userId), userId);
  let job: ActiveDownload | null = null;
  let code = 1;
  let stderrTail: string[] = [];
  let anonymousRefused = false;

  for (let attemptIndex = 0; attemptIndex < cookieAttempts.length; attemptIndex++) {
    const useCookies = cookieAttempts[attemptIndex];
    const args = [...baseArgs];

    let proc: ReturnType<typeof Bun.spawn>;
    try {
      proc = Bun.spawn([YTDLP, ...ytdlpAttemptArgs(args, useCookies, useCookies ? downloadCookiesFile(userId) : null)], { stdout: "pipe", stderr: "pipe" });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      const failed = await database.prepare("UPDATE downloads SET status = 'error', error = ?, progress_percent = NULL, progress_total_bytes = NULL, progress_speed = NULL, worker_id = NULL, worker_heartbeat_at_ms = NULL WHERE video_id = ? AND status = 'downloading' AND worker_id = ?").run(error, videoId, DOWNLOAD_WORKER_ID);
      if (failed.changes > 0) {
        notifyDownloadChanged(videoId);
        await notifyDownloadFailure(videoId, error);
      } else {
        await unlinkFiles(videoId);
      }
      invalidateYtdlpStatus(); // binary may have moved — re-check on next tick
      log.error("downloads.spawn_failed", { videoId, error });
      active = null;
      return;
    }

    if (job) job.proc = proc;
    else job = { videoId, proc, percent: 0, totalBytes: null, speed: null, cancelled: false, preempted: false };
    active = job;
    const attemptStderr: string[] = [];
    let checkingOwnership = false;
    const ownershipTimer = setInterval(() => {
      if (checkingOwnership || !job) return;
      checkingOwnership = true;
      database.prepare(`
        UPDATE downloads SET worker_heartbeat_at_ms = ?
        WHERE video_id = ? AND status = 'downloading' AND worker_id = ?
        RETURNING video_id, priority
      `).get<{ video_id: string; priority: number }>(Date.now(), videoId, DOWNLOAD_WORKER_ID)
        .then(async (owned) => {
          if (!job) return;
          if (!owned) {
            job.cancelled = true;
            try { job.proc.kill(); } catch {}
            return;
          }
          if (Number(owned.priority) === 1) return;
          const priorityWaiting = await database.prepare("SELECT 1 AS waiting FROM downloads WHERE status='queued' AND priority=1 LIMIT 1").get();
          if (!priorityWaiting || !job) return;
          job.preempted = true;
          try { job.proc.kill(); } catch {}
        })
        .catch((error) => log.warn("downloads.ownership_check_failed", { videoId, error: error instanceof Error ? error.message : String(error) }))
        .finally(() => { checkingOwnership = false; });
    }, WORKER_HEARTBEAT_INTERVAL_MS);
    ownershipTimer.unref?.();

    try {
      await Promise.all([
        readLines(proc.stdout as ReadableStream<Uint8Array>, (line) => {
          const m = line.match(PROGRESS_RE);
          if (!m || !job) return;
          job.percent = Number(m[1]);
          if (m[2] && m[3]) job.totalBytes = parseBytes(m[2], m[3]);
          if (m[4]) job.speed = m[4];
          if (Date.now() - lastProgressEventAt >= 1_000) {
            lastProgressEventAt = Date.now();
            void database.prepare("UPDATE downloads SET progress_percent=?, progress_total_bytes=?, progress_speed=?, worker_heartbeat_at_ms=? WHERE video_id=? AND status='downloading' AND worker_id=?")
              .run(job.percent, job.totalBytes, job.speed, Date.now(), videoId, DOWNLOAD_WORKER_ID)
              .catch((error) => log.warn("downloads.progress_persist_failed", { videoId, error: error instanceof Error ? error.message : String(error) }));
            notifyDownloadChanged(videoId);
          }
        }),
        readLines(proc.stderr as ReadableStream<Uint8Array>, (line) => {
          if (!line.trim()) return;
          attemptStderr.push(line.trim());
          if (attemptStderr.length > 8) attemptStderr.shift();
        }),
      ]);
    } catch {}
    try {
      code = await proc.exited;
    } finally {
      clearInterval(ownershipTimer);
    }
    stderrTail = attemptStderr;
    if (!job.cancelled && !job.preempted) recordYtdlpRun(code, stderrTail.join("\n"));

    if (!useCookies && code !== 0) anonymousRefused ||= isAnonymousAddressRefusal(stderrTail.at(-1) ?? "");
    if (code === 0) recordDownloadAttempt(userId, useCookies, true, anonymousRefused);

    if (code === 0 || job.cancelled || job.preempted) break;
    if (cookieAttempts[attemptIndex + 1]) {
      log.info("downloads.retry_with_cookies", {
        videoId,
        reason: stderrTail.at(-1) ?? `yt-dlp exited with code ${code}`,
      });
    }
  }
  active = null;

  if (!job) return;

  const durableState = await database.prepare("SELECT status, worker_id FROM downloads WHERE video_id = ?").get(videoId) as { status: string; worker_id: string | null } | null;
  if (durableState?.status !== "downloading" || durableState.worker_id !== DOWNLOAD_WORKER_ID) {
    // Cancellation can arrive through any HTTP replica. The database
    // tombstone is the cross-process signal; clean up output produced before
    // yt-dlp noticed it only after the child process has stopped.
    await unlinkFiles(videoId);
    return;
  }

  if (job.cancelled) {
    await unlinkFiles(videoId);
    return;
  }

  if (job.preempted) {
    // Killed to make room for a priority download — back in line, partial
    // files intact so the resume picks up where it stopped.
    await database.prepare("UPDATE downloads SET status = 'queued', attempts = attempts - 1, progress_percent = NULL, progress_total_bytes = NULL, progress_speed = NULL, worker_id = NULL, worker_heartbeat_at_ms = NULL WHERE video_id = ? AND status = 'downloading' AND worker_id = ?").run(videoId, DOWNLOAD_WORKER_ID);
    notifyDownloadChanged(videoId);
    return;
  }

  if (code === 0) {
    const files = (await filesFor(videoId)).filter((f) => !SIDECAR_EXT.some((ext) => f.toLowerCase().endsWith(ext)));
    const path = files.sort((a, b) => statSync(b).size - statSync(a).size)[0];
    if (path) {
      const size = statSync(path).size;
      try { writeDownloadManifest(videoId, path, size); } catch (e) {
        log.warn("downloads.manifest_failed", { videoId, error: e instanceof Error ? e.message : String(e) });
      }
      if (s.write_nfo === 1) {
        try { await writeNfoFile(videoId, base); } catch (e) {
          log.warn("downloads.nfo_failed", { videoId, error: e instanceof Error ? e.message : String(e) });
        }
      }
      const completed = await database.prepare("UPDATE downloads SET status = 'done', path = ?, size_bytes = ?, error = NULL, finished_at = datetime('now'), progress_percent = NULL, progress_total_bytes = NULL, progress_speed = NULL, worker_id = NULL, worker_heartbeat_at_ms = NULL WHERE video_id = ? AND status = 'downloading' AND worker_id = ?")
        .run(path, size, videoId, DOWNLOAD_WORKER_ID);
      if (completed.changes === 0) {
        await unlinkFiles(videoId);
        return;
      }
      notifyDownloadChanged(videoId);
      log.info("downloads.done", { videoId, size, path });
      // Seek-preview sheets are a rebuildable extra: generated in the background
      // so the queue moves on, and a failure only logs a warning.
      if (s.trickplay_enabled === 1) void trickplay.ensure(path, Number(s.trickplay_interval));
      if (s.write_subs === 1 || s.write_auto_subs === 1) {
        // Subtitles are optional sidecars. A missing language or a YouTube 429
        // must never turn a successfully downloaded video into a failed job.
        await fetchSubtitleSidecars(userId, videoId, String(s.sub_langs ?? ""), {
          manual: s.write_subs === 1,
          automatic: s.write_auto_subs === 1,
        });
      }
      return;
    }
  }
  const error = stderrTail.slice(-3).join(" | ") || `yt-dlp exited with code ${code}`;
  const failed = await database.prepare("UPDATE downloads SET status = 'error', error = ?, progress_percent = NULL, progress_total_bytes = NULL, progress_speed = NULL, worker_id = NULL, worker_heartbeat_at_ms = NULL WHERE video_id = ? AND status = 'downloading' AND worker_id = ?").run(error, videoId, DOWNLOAD_WORKER_ID);
  if (failed.changes === 0) {
    await unlinkFiles(videoId);
    return;
  }
  notifyDownloadChanged(videoId);
  await notifyDownloadFailure(videoId, error);
  log.error("downloads.failed", { videoId, code, error });
}

const {
  destroyHlsSession,
  getAudioHeadResponse,
  getAudioResponse,
  getAudioVodPlaylist,
  getHlsPlaylist,
  getHlsResource,
  getHlsSegment,
  hasHlsSession,
  getLiveAudioPlaylist,
  getLiveAudioResource,
  isSegmentName,
  invalidateAudioSources, retryAudioSource,
  liveStreamEnabled,
  resetHlsScratch,
} = createDownloadStreaming({
  DOWNLOADS_DIR,
  YTDLP,
  dlEnabled,
  dlSettings,
  downloadCookiesConfigured,
  downloadCookiesFile,
  prioritizeDownload,
  readLines,
  ytdlpStatus,
});

const { getDirectVideoResponse, invalidateDirectVideoSources: invalidateProgressiveVideoSources } = createDownloadVideoProgressiveStreaming({
  YTDLP,
  dlSettings,
  downloadCookiesConfigured,
  downloadCookiesFile,
  ytdlpStatus,
});

function invalidateDirectVideoSources(userId: number): void {
  invalidateProgressiveVideoSources(userId);
  directVideoStreaming.invalidateDirectHlsSources(userId);
}

export { destroyHlsSession, getAudioHeadResponse, getAudioResponse, getAudioVodPlaylist, getDirectVideoResponse, getHlsPlaylist, getHlsResource, getHlsSegment, hasHlsSession, getLiveAudioPlaylist, getLiveAudioResource, invalidateAudioSources, invalidateDirectVideoSources, isSegmentName, liveStreamEnabled, retryAudioSource };
export const ensureMobilePlayback = mobilePlayback.ensure;
export const ensureTrickplay = trickplay.ensure;
export const requestTrickplay = trickplay.request;
// ---------- scheduler ----------

let ticking = false;
let lastCleanupAt = 0;

async function recoverStaleDownloads(): Promise<number> {
  const recovered = await database.prepare(`
    UPDATE downloads
    SET status = 'queued', progress_percent = NULL, progress_total_bytes = NULL,
        progress_speed = NULL, worker_id = NULL, worker_heartbeat_at_ms = NULL
    WHERE status = 'downloading'
      AND (worker_heartbeat_at_ms IS NULL OR worker_heartbeat_at_ms < ?)
  `).run(Date.now() - WORKER_STALE_AFTER_MS);
  if (recovered.changes > 0) log.warn("downloads.stale_workers_recovered", { count: recovered.changes });
  return recovered.changes;
}

async function tick() {
  if (maintenanceActive() || renamingDownloads) return;
  if (ticking) return;
  const releaseMutation = beginMutation();
  if (!releaseMutation) return;
  ticking = true;
  try {
    await recoverStaleDownloads();
    if (!await dlEnabled()) return;
    if (!(await ytdlpStatus())) return;
    const cleanupSettings = await dlSettings();
    await autoEnqueue();
    await retryErrors();
    if (Date.now() - lastCleanupAt > CLEANUP_INTERVAL_MS) {
      lastCleanupAt = Date.now();
      await cleanup(cleanupSettings);
    }
    if (!active) {
      const next = await pickNext();
      // Fire and forget: `active` guards concurrency, ticks keep flowing.
      if (next) {
        const runRelease = beginMutation();
        if (runRelease) runDownload(next.userId, next.videoId, next.settings)
          .catch((e) => log.error("downloads.run_failed", { videoId: next.videoId, error: e instanceof Error ? e.message : String(e) }))
          .finally(runRelease);
      }
    }
  } finally {
    ticking = false;
    releaseMutation();
  }
}

export async function startDownloader() {
  if (!backgroundTasksEnabled()) return;
  if (downloaderStarted) return;
  // Drop any HLS streaming scratch left behind by a previous run.
  resetHlsScratch();
  await migrateLegacyDownloadCookies();
  await migrateLegacyDownloadAutomation();
  if (await ytdlpStatus()) await ytdlpJavascriptRuntimeStatus();
  // Recover only abandoned jobs. A previous allocation may still be alive
  // during a rollout, so a fresh heartbeat must retain ownership.
  await recoverStaleDownloads();
  // Older versions treated optional subtitle failures as a failed video. Give
  // those jobs one clean run through the new video-first pipeline.
  const recoveredSubtitleFailures = (await database.prepare(`
    UPDATE downloads SET status = 'queued', error = NULL, attempts = 0
    WHERE status = 'error' AND (
      error LIKE '%Unable to download video subtitles%'
      OR error LIKE '%Unable to download subtitles%'
      OR error LIKE '%Unable to download automatic captions%'
    )
  `).run()).changes;
  if (recoveredSubtitleFailures > 0) log.info("downloads.subtitle_failures_requeued", { count: recoveredSubtitleFailures });
  downloaderStarted = true;
  // Queue mutations performed by an HTTP-only replica arrive through the
  // PostgreSQL event relay, so the worker can react without waiting for the
  // regular 30-second safety tick.
  subscribeToAppEvents((event) => { if (event.topic === "downloads") kickDownloader(); });
  const reportTickError = (error: unknown) => log.error("downloads.tick_failed", { error: error instanceof Error ? error.message : String(error) });
  setTimeout(() => tick().catch(reportTickError), 8_000);
  setInterval(() => tick().catch(reportTickError), TICK_INTERVAL_MS);
  const updateYtdlp = () => ytdlpSelfUpdate().catch((error) => log.warn("downloads.ytdlp_update_failed", { error: error instanceof Error ? error.message : String(error) }));
  setTimeout(updateYtdlp, 10_000);
  setInterval(updateYtdlp, 60 * 60_000);
  const recordsByStatus = Object.fromEntries((await database.prepare("SELECT status AS name, COUNT(*) AS count FROM downloads GROUP BY status").all() as { name: string; count: number }[]).map((row) => [row.name, Number(row.count)]));
  log.info("scheduler.downloads", { dir: DOWNLOADS_DIR, intervalMs: TICK_INTERVAL_MS, enabled: await dlEnabled(), recordsByStatus });
}
