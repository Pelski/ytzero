import { database } from "./database";
import { type ChannelFeed, classifyIsShort, fetchAllChannelStreams, fetchAllChannelVideos, fetchChannelAbout, fetchChannelFeed, fetchChannelPlaylists, fetchChannelStreams, fetchChannelSubscriberCountFromWatch, fetchChannelVideos, fetchChannelVideosDurations, fetchLiveInfo, fetchPlaylistFeed, fetchPlaylistSnapshot, fetchVideoInfo, fetchVideoPublishedAt, isDeletedVideoError, isPrivateVideoError } from "./youtube";
import { MetadataCookieFallbackBudget } from "./videoMetadataFallback";
import { applyAutoTags } from "./autotags";
import { applyPlaylistRulesToVideo } from "./userPlaylists";
import { applyFilterRules, reapplyFilterRules } from "./filterRules";
import { log } from "./logger";
import { CHANNEL_PLAYLIST_CACHE_VERSION, ensureChannelPlaylist, saveChannelPlaylists, savePlaylistMemberships } from "./channelPlaylists";
import { preserveChannelMedia, preservePlaylistMedia } from "./channelMedia";
import { notifyChannelVideos, notifyFollowedPlaylistVideos, notifyTagRuleMatches } from "./notifications";
import { IMPORTED_CHANNEL_ID } from "./takeout";
import { beginMutation, maintenanceActive } from "./maintenance";
import { estimateUploadCadenceMs, selectRefreshBatch, targetRefreshIntervalMs, type RefreshCandidate } from "./adaptiveRefresh";
import { adaptiveRefreshOptions, videoMaintenanceMaxAgeDays } from "./adaptiveRefreshConfig";
import { publishAppEventSoon } from "./appEvents";
import { configuredTimeZone } from "./timeZone";
import { manualScheduleIsDue, nextScheduleOccurrenceMs, parseManualRefreshSchedule } from "./channelRefreshSchedule";
import { liveStatusChanged, resolveActiveLivestreams, type StoredLiveStatus } from "./liveStatus";
import { channelSyncJobIsRunning } from "./channelSyncRuntime";
import { isYouTubeRateLimitError, isYouTubeRefusalError } from "./youtubeRateLimit";
import { RSS_VIDEO_UPSERT_SQL } from "./videoUpserts";
import { syncChannelVideoAvailability } from "./videoAvailabilitySync";
import { inferIsShortFromMetadata, shortCheckRetryInterval } from "./shortClassification";
import { isLocalChannelId } from "./localChannels";
const upsertVideo = database.prepare(RSS_VIDEO_UPSERT_SQL);
const videoExists = database.prepare("SELECT 1 FROM videos WHERE video_id = ?");
// Politeness limits for the playlist scan during a manual sync, to avoid
// tripping YouTube's rate limiting (HTTP 429).
const MAX_SYNC_PLAYLISTS = 25;
const PLAYLIST_SYNC_DELAY_MS = 800;
const EXACT_DATE_BACKFILL_LIMIT = 18;
const EXACT_DATE_BACKFILL_CONCURRENCY = 3;
const VIDEO_MAINTENANCE_MAX_AGE_DAYS = videoMaintenanceMaxAgeDays();
const VIDEO_MAINTENANCE_CUTOFF = `-${VIDEO_MAINTENANCE_MAX_AGE_DAYS} days`;

async function feedRefreshCandidates(): Promise<RefreshCandidate[]> {
  const channelRows = await database.prepare(`
    SELECT c.channel_id, c.added_at, c.last_refreshed_at,
           c.feed_refresh_attempted_at, c.feed_refresh_failures,
           c.refresh_schedule_days, c.refresh_schedule_time
    FROM channels c
    WHERE c.channel_id IN (SELECT channel_id FROM user_channels WHERE followed = 1)
      AND c.manual_status = 'active'
      AND c.channel_id NOT LIKE 'local:%'
  `).all() as {
    channel_id: string;
    added_at: string | null;
    last_refreshed_at: string | null;
    feed_refresh_attempted_at: string | null;
    feed_refresh_failures: number;
    refresh_schedule_days: string | null;
    refresh_schedule_time: string | null;
  }[];
  if (channelRows.length === 0) return [];

  const recentUploads = database.prepare(`
    SELECT published_at FROM videos
    WHERE channel_id = ?
      AND published_at IS NOT NULL AND published_at != ''
      AND live_status NOT IN ('live', 'upcoming')
    ORDER BY published_at DESC
    LIMIT 6
  `);

  return Promise.all(channelRows.map(async (row) => {
    const manualSchedule = parseManualRefreshSchedule(row.refresh_schedule_days, row.refresh_schedule_time);
    return {
      channelId: row.channel_id,
      addedAt: row.added_at,
      lastRefreshedAt: row.last_refreshed_at,
      lastAttemptedAt: row.feed_refresh_attempted_at,
      consecutiveFailures: Number(row.feed_refresh_failures) || 0,
      publishedAt: (await recentUploads.all(row.channel_id) as { published_at: string }[]).map((video) => video.published_at),
      manualSchedule,
      manualDue: manualSchedule ? manualScheduleIsDue(manualSchedule, row.feed_refresh_attempted_at, Date.now(), configuredTimeZone()) : false,
    };
  }));
}

export async function channelRefreshDiagnostics(channelId: string) {
  const row = await database.prepare(`
    SELECT added_at, last_refreshed_at, feed_refresh_attempted_at,
           feed_refresh_failures, refresh_schedule_days, refresh_schedule_time
    FROM channels WHERE channel_id = ?
  `).get(channelId) as {
    added_at: string | null; last_refreshed_at: string | null; feed_refresh_attempted_at: string | null;
    feed_refresh_failures: number; refresh_schedule_days: string | null; refresh_schedule_time: string | null;
  } | null;
  if (!row) return null;
  const publishedAt = (await database.prepare(`
    SELECT published_at FROM videos
    WHERE channel_id = ? AND published_at IS NOT NULL AND published_at != ''
      AND live_status NOT IN ('live', 'upcoming')
    ORDER BY published_at DESC LIMIT 6
  `).all(channelId) as { published_at: string }[]).map((video) => video.published_at);
  const candidate: RefreshCandidate = {
    channelId, addedAt: row.added_at, lastRefreshedAt: row.last_refreshed_at,
    lastAttemptedAt: row.feed_refresh_attempted_at,
    consecutiveFailures: Number(row.feed_refresh_failures) || 0, publishedAt,
  };
  const options = adaptiveRefreshOptions();
  const cadenceMs = estimateUploadCadenceMs(publishedAt);
  const targetIntervalMs = targetRefreshIntervalMs(candidate, options);
  const lastAttemptMs = row.feed_refresh_attempted_at
    ? Date.parse(`${row.feed_refresh_attempted_at.replace(" ", "T")}Z`)
    : null;
  const manualSchedule = parseManualRefreshSchedule(row.refresh_schedule_days, row.refresh_schedule_time);
  const timeZone = configuredTimeZone();
  return {
    mode: manualSchedule ? "manual" as const : "adaptive" as const,
    days: manualSchedule?.days ?? [],
    times: manualSchedule?.times ?? ["18:02"],
    timeZone,
    nextManualAt: manualSchedule ? new Date(nextScheduleOccurrenceMs(manualSchedule, Date.now(), timeZone)).toISOString() : null,
    automatic: {
      sampleCount: publishedAt.length,
      cadenceMs,
      targetIntervalMs,
      consecutiveFailures: candidate.consecutiveFailures,
      lastAttemptedAt: lastAttemptMs !== null && Number.isFinite(lastAttemptMs) ? new Date(lastAttemptMs).toISOString() : null,
      nextRefreshAt: lastAttemptMs !== null && Number.isFinite(lastAttemptMs) ? new Date(lastAttemptMs + targetIntervalMs).toISOString() : null,
    },
  };
}

export async function followedChannelStatusCounts(): Promise<Record<string, number>> {
  const rows = await database.prepare(`
    SELECT c.manual_status AS status, COUNT(DISTINCT c.channel_id) AS count
    FROM channels c
    JOIN user_channels uc ON uc.channel_id = c.channel_id AND uc.followed = 1
    GROUP BY c.manual_status
  `).all() as { status: string; count: number }[];
  return Object.fromEntries(rows.map((row) => [row.status, Number(row.count)]));
}

async function backfillExactPublishedDates(channelId: string): Promise<{ recovered: number; rateLimited: boolean }> {
  const ids = (await database.prepare(`
    SELECT video_id FROM videos
    WHERE channel_id = ?
      AND is_private = 0
      AND is_unavailable = 0
      AND (published_at IS NULL OR published_at = '' OR published_at_approximate = 1)
    ORDER BY
      CASE WHEN published_at IS NULL OR published_at = '' THEN 0 ELSE 1 END,
      created_at DESC,
      published_at DESC
    LIMIT ?
  `).all(channelId, EXACT_DATE_BACKFILL_LIMIT) as { video_id: string }[]).map((row) => row.video_id);
  const update = database.prepare(`
    UPDATE videos
    SET published_at = ?, published_at_approximate = 0
    WHERE video_id = ? AND (published_at IS NULL OR published_at = '' OR published_at_approximate = 1)
  `);
  let recovered = 0;
  let rateLimited = false;
  for (let i = 0; i < ids.length; i += EXACT_DATE_BACKFILL_CONCURRENCY) {
    await Promise.all(ids.slice(i, i + EXACT_DATE_BACKFILL_CONCURRENCY).map(async (videoId) => {
      try {
        const publishedAt = await fetchVideoPublishedAt(videoId);
        if (publishedAt) recovered += (await update.run(publishedAt, videoId)).changes;
      } catch (error) {
        rateLimited ||= isYouTubeRateLimitError(error);
        // Members-only and otherwise restricted videos may not expose a watch
        // payload. Their channel-card relative date remains the honest fallback.
      }
    }));
    if (rateLimited) break;
    if (i + EXACT_DATE_BACKFILL_CONCURRENCY < ids.length) await Bun.sleep(120);
  }
  if (recovered > 0) log.info("video.published_dates_recovered", { requested: ids.length, recovered });
  return { recovered, rateLimited };
}

async function refreshChannelMetadata(channelId: string, forceSubscriberRefresh = false) {
  const about = await fetchChannelAbout(channelId);
  const watchSubscriber = about.subscriberCount ? null : await fetchChannelSubscriberCountFromWatch(channelId).catch((error) => {
    if (isYouTubeRateLimitError(error)) throw error;
    return null;
  });
  const subscriberCount = about.subscriberCount || watchSubscriber?.subscriberCount || null;
  const aboutWithSubscriber = subscriberCount && subscriberCount !== about.subscriberCount
    ? { ...about, subscriberCount }
    : about;
  const aboutForStorage = await preserveChannelMedia(channelId, aboutWithSubscriber);
  await database.prepare(
    `UPDATE channels SET
       about_json = ?,
       about_fetched_at = datetime('now'),
       thumbnail = COALESCE(?, thumbnail),
       title = COALESCE(?, title),
       subscriber_count = CASE WHEN ? = 1 THEN ? ELSE COALESCE(?, subscriber_count) END,
       avatar_checked_at = datetime('now')
     WHERE channel_id = ?`
  ).run(
    JSON.stringify(aboutForStorage),
    aboutForStorage.avatar || null,
    aboutForStorage.title || null,
    forceSubscriberRefresh ? 1 : 0,
    subscriberCount,
    subscriberCount,
    channelId
  );
  log.info("channel.metadata_refreshed", {
    channelId,
    title: about.title,
    handle: about.handle,
    subscriberCount,
    subscriberCountSource: about.subscriberCount ? "channel-header" : watchSubscriber ? "watch-owner" : null,
    watchOwnerChannelId: watchSubscriber?.ownerChannelId || null,
    hasSubscriberCount: Boolean(subscriberCount),
  });
}

// Playlist snapshots are sparse, while RSS is rich but short. Preserve every
// existing rich value and fill only fields that are still missing.
const insertPlaylistVideo = database.prepare(`
  INSERT INTO videos (video_id, channel_id, title, description, thumbnail, published_at, views, likes, duration)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(video_id) DO UPDATE SET
    title = CASE WHEN TRIM(videos.title) = '' THEN excluded.title ELSE videos.title END,
    description = CASE WHEN TRIM(videos.description) = '' THEN excluded.description ELSE videos.description END,
    thumbnail = CASE WHEN TRIM(videos.thumbnail) = '' THEN excluded.thumbnail ELSE videos.thumbnail END,
    published_at = COALESCE(videos.published_at, excluded.published_at),
    views = COALESCE(excluded.views, videos.views),
    likes = COALESCE(excluded.likes, videos.likes),
    duration = CASE
      WHEN (videos.duration IS NULL OR TRIM(videos.duration) = '')
        AND excluded.duration IS NOT NULL AND TRIM(excluded.duration) != ''
      THEN excluded.duration
      ELSE videos.duration
    END,
    is_private = 0
`);

const ensureChannel = database.prepare(`
  INSERT INTO channels (channel_id, title, url, thumbnail, followed, external)
  VALUES (?, ?, ?, '', 0, 1)
  ON CONFLICT(channel_id) DO NOTHING
`);

/**
 * Import every video from a playlist feed into the owning channel, skipping
 * duplicates. New videos get the same tagging/rule treatment as RSS uploads.
 * The channel row is created (as external) when not already present.
 */
export async function importPlaylistVideos(playlistId: string, force = false, userId?: number): Promise<{ added: number; channelId: string }> {
  // RSS-less playlists (podcasts) have no feed. The owner then comes from the
  // channel playlists tab that listed them, or from the playlist's own videos.
  const loadedFeed = await fetchPlaylistFeed(playlistId, force, userId).catch((error) => {
    if (isYouTubeRateLimitError(error) || isYouTubeRefusalError(error)) throw error;
    return null;
  });
  const feed = { ...(loadedFeed ?? { playlistId, title: "", channelId: "", channelTitle: "", videos: [] }) };
  if (!feed.channelId) {
    const known = await database.prepare("SELECT channel_id FROM channel_playlists WHERE playlist_id = ?").get(playlistId) as { channel_id: string } | null;
    feed.channelId = known?.channel_id ?? "";
  }
  const snapshot = await fetchPlaylistSnapshot(playlistId, force, userId).catch((error) => {
    if (isYouTubeRateLimitError(error) || !loadedFeed) throw error;
    return {
      videos: feed.videos.map((video, index) => ({
        videoId: video.videoId, title: video.title, thumbnail: video.thumbnail,
        channelTitle: video.channelTitle || feed.channelTitle,
        channelId: video.channelId || feed.channelId, duration: "", index,
      })),
      complete: false,
    };
  });
  if (!feed.channelId) {
    const owners = new Set(snapshot.videos.map((video) => video.channelId).filter(Boolean));
    if (owners.size === 1) feed.channelId = [...owners][0];
  }
  if (!feed.channelId) return { added: 0, channelId: "" };
  if (!feed.channelTitle) feed.channelTitle = snapshot.videos.find((video) => video.channelId === feed.channelId && video.channelTitle)?.channelTitle ?? "";
  const richById = new Map(feed.videos.map((video) => [video.videoId, video]));

  await ensureChannel.run(feed.channelId, feed.channelTitle, `https://www.youtube.com/channel/${feed.channelId}`);
  await ensureChannelPlaylist(playlistId, feed.channelId);
  await database.prepare(`UPDATE channel_playlists SET
      title = CASE WHEN TRIM(?) != '' THEN ? ELSE title END,
      thumbnail = CASE WHEN TRIM(?) != '' THEN ? ELSE thumbnail END,
      video_count = ?, updated_at = datetime('now')
    WHERE playlist_id = ?`).run(
      feed.title, feed.title,
      snapshot.videos[0]?.thumbnail || "", snapshot.videos[0]?.thumbnail || "",
      String(snapshot.videos.length), playlistId,
    );
  const inheritChannelTags = database.prepare(
    "INSERT OR IGNORE INTO video_tags (video_id, tag_id, source) SELECT ?, tag_id, 'channel' FROM channel_tags WHERE channel_id = ?"
  );

  let added = 0;
  // Rule notifications are collected here and sent after the import transaction
  // commits, so an external provider never runs inside an open transaction.
  const tagRuleMatches: Array<{ videoId: string; matches: Awaited<ReturnType<typeof applyAutoTags>> }> = [];
  const importAll = database.transaction(async (videos: typeof snapshot.videos) => {
    for (const v of videos) {
      const rich = richById.get(v.videoId);
      const ownerChannelId = v.channelId || rich?.channelId || feed.channelId;
      const ownerChannelTitle = v.channelTitle || rich?.channelTitle || feed.channelTitle;
      await ensureChannel.run(ownerChannelId, ownerChannelTitle, `https://www.youtube.com/channel/${ownerChannelId}`);
      const isNew = !await videoExists.get(v.videoId);
      await insertPlaylistVideo.run(
        v.videoId,
        ownerChannelId,
        rich?.title || v.title,
        rich?.description || "",
        rich?.thumbnail || v.thumbnail,
        rich?.publishedAt || null,
        rich?.views ?? null,
        rich?.likes ?? null,
        v.duration || null,
      );
      if (isNew) {
        tagRuleMatches.push({ videoId: v.videoId, matches: await applyAutoTags(v.videoId, rich?.title || v.title, rich?.description || "") });
        await applyFilterRules(v.videoId, ownerChannelId, rich?.title || v.title, rich?.description || "");
        await applyPlaylistRulesToVideo(v.videoId);
        await inheritChannelTags.run(v.videoId, ownerChannelId);
        added++;
      }
    }
  });
  await importAll(snapshot.videos);
  for (const entry of tagRuleMatches) await notifyTagRuleMatches(entry.videoId, entry.matches);
  const discoveredVideoIds = await savePlaylistMemberships(playlistId, snapshot.videos.map((video) => video.videoId), snapshot.complete);
  const notificationsCreated = await notifyFollowedPlaylistVideos(playlistId, discoveredVideoIds);
  await database.prepare("UPDATE channel_playlists SET last_synced_at = datetime('now'), sync_attempted_at = datetime('now') WHERE playlist_id = ?").run(playlistId);

  // Playlist snapshots already include durations, so settle the free cases
  // immediately. Persisted backoff bounds the remaining network checks.
  backfillShorts(snapshot.videos.map((v) => v.videoId)).catch((error) => {
    log.warn("playlist.shorts_backfill_failed", { playlistId, error: error instanceof Error ? error.message : String(error) });
  });
  if (added > 0) {
    log.info("playlist.import.added", { playlistId, channelId: feed.channelId, added });
  }
  if (notificationsCreated > 0) log.info("playlist.notifications_created", { playlistId, videos: discoveredVideoIds.length, notifications: notificationsCreated });
  return { added, channelId: feed.channelId };
}

const playlistSyncsInFlight = new Map<string, Promise<{ added: number; channelId: string }>>();

export async function syncPlaylist(playlistId: string, userId?: number): Promise<{ added: number; channelId: string }> {
  const current = playlistSyncsInFlight.get(playlistId);
  if (current) return current;
  await database.prepare("UPDATE channel_playlists SET sync_attempted_at = datetime('now') WHERE playlist_id = ?").run(playlistId);
  const task = importPlaylistVideos(playlistId, true, userId).finally(() => playlistSyncsInFlight.delete(playlistId));
  playlistSyncsInFlight.set(playlistId, task);
  return task;
}

/** Refresh a channel's public playlist catalogue and then every playlist's
 * contents, without scanning the channel's regular videos/shorts tabs. */
export async function syncChannelPlaylists(channelId: string, userId?: number): Promise<{
  playlists: Awaited<ReturnType<typeof fetchChannelPlaylists>>;
  added: number;
  synced: number;
  errors: number;
}> {
  const playlists = await preservePlaylistMedia(channelId, await fetchChannelPlaylists(channelId, true, userId));
  await saveChannelPlaylists(channelId, playlists);
  await database.prepare("UPDATE channels SET playlists_json = ?, playlists_fetched_at = datetime('now'), playlists_cache_version = ? WHERE channel_id = ?")
    .run(JSON.stringify(playlists), CHANNEL_PLAYLIST_CACHE_VERSION, channelId);

  let added = 0;
  let synced = 0;
  let errors = 0;
  for (let index = 0; index < playlists.length; index++) {
    const playlist = playlists[index];
    try {
      const result = await syncPlaylist(playlist.playlistId, userId);
      added += result.added;
      synced++;
    } catch (error) {
      errors++;
      const message = error instanceof Error ? error.message : String(error);
      log.warn("channel.playlists_only.playlist_failed", { channelId, playlistId: playlist.playlistId, error: message });
      if (isYouTubeRateLimitError(error)) break;
    }
    if (index < playlists.length - 1) await Bun.sleep(PLAYLIST_SYNC_DELAY_MS);
  }
  log.info("channel.playlists_only.complete", { channelId, playlists: playlists.length, synced, added, errors });
  return { playlists, added, synced, errors };
}

/** Store a fetched RSS feed: new uploads become visible, tagged and filtered,
 * and the feed's authoritative /shorts/ links settle is_short without a request. */
async function storeChannelFeed(channelId: string, feed: ChannelFeed): Promise<{ added: number; discoveredVideoIds: string[] }> {
  const inheritChannelTags = database.prepare(
    "INSERT OR IGNORE INTO video_tags (video_id, tag_id, source) SELECT ?, tag_id, 'channel' FROM channel_tags WHERE channel_id = ?"
  );

  let added = 0; const discoveredVideoIds: string[] = [];
  for (const v of feed.videos) {
    const isNew = !await videoExists.get(v.videoId);
    await upsertVideo.run(v.videoId, channelId, v.title, v.title, v.description, v.thumbnail, v.publishedAt, v.views, v.likes);
    if (isNew) {
      await notifyTagRuleMatches(v.videoId, await applyAutoTags(v.videoId, v.title, v.description));
      await applyFilterRules(v.videoId, channelId, v.title, v.description);
      await applyPlaylistRulesToVideo(v.videoId);
      await inheritChannelTags.run(v.videoId, channelId);
      added++; discoveredVideoIds.push(v.videoId);
      log.info("video.added", { source: "rss", channelId, videoId: v.videoId, title: v.title, publishedAt: v.publishedAt });
    }
  }
  const markRssShort = database.prepare("UPDATE videos SET is_short = 1, short_check_next_attempt_at = NULL WHERE video_id = ? AND COALESCE(is_short, 0) = 0");
  for (const v of feed.videos) {
    if (v.isShort && (await markRssShort.run(v.videoId)).changes > 0) log.info("video.short_checked", { videoId: v.videoId, isShort: true, source: "rss" });
  }
  return { added, discoveredVideoIds };
}

export async function refreshChannel(channelId: string, userId?: number): Promise<{ added: number }> {
  if (isLocalChannelId(channelId)) throw new Error("local channels must be scanned from their folder");
  const startedAt = Date.now();
  const feed = await fetchChannelFeed(channelId, userId);
  // Settle the feed before any YouTube call below can be refused.
  const { added, discoveredVideoIds } = await storeChannelFeed(channelId, feed);
  // The feed is stored: new uploads are already visible. Everything below is
  // enrichment, so a refusal or rate limit there must not fail the channel.
  const enrich = async (step: string, work: () => Promise<void>) => {
    try { await work(); } catch (error) {
      log.warn(`channel.${step}_failed`, { channelId, error: error instanceof Error ? error.message : String(error) });
    }
  };
  // RSS carries the uploader's title. Only a newly arriving upload warrants
  // an extra channel-page request to display YouTube's translated card title.
  if (added > 0) {
    await enrich("localized_titles", async () => {
      const localized = await fetchChannelVideos(channelId, userId);
      const relabel = database.prepare("UPDATE videos SET title = ? WHERE video_id = ? AND channel_id = ?");
      for (const video of localized) await relabel.run(video.title, video.videoId, channelId);
      // Filters ran on the creator's title; a keyword may only appear in the translation.
      for (const videoId of discoveredVideoIds) await reapplyFilterRules(videoId, channelId);
    });
  }
  await enrich("availability_check", async () => {
    const availability = await syncChannelVideoAvailability(
      channelId,
      new Set(feed.videos.map((video) => video.videoId)),
    );
    if (availability.rateLimited) throw new Error("YouTube availability check failed (429)");
  });

  const missingDuration = await database.prepare(
    `SELECT 1 FROM videos
     WHERE channel_id = ? AND is_unavailable = 0
       AND is_private = 0
       AND (duration IS NULL OR TRIM(duration) = '')
       AND live_status IN ('none', 'was_live')
       AND COALESCE(published_at, created_at) >= datetime('now', ?)
     LIMIT 1`
  ).get(channelId, VIDEO_MAINTENANCE_CUTOFF);
  if (missingDuration) {
    try {
      const durations = await fetchChannelVideosDurations(channelId, userId);
      const upd = database.prepare("UPDATE videos SET duration = ? WHERE video_id = ? AND (duration IS NULL OR TRIM(duration) = '')");
      for (const d of durations) await upd.run(d.duration, d.videoId);
    } catch (error) {
      log.warn("channel.duration_refresh_failed", { channelId, error: error instanceof Error ? error.message : String(error) });
    }
  }

  // Duration is a free, authoritative negative Shorts signal. Populate it
  // before asking the Shorts route so ordinary long videos never hit YouTube.
  await enrich("shorts_backfill", () => backfillShorts(feed.videos.map((v) => v.videoId)));

  if (feed.channelTitle) {
    await database.prepare(
      "UPDATE channels SET title = ?, last_refreshed_at = datetime('now') WHERE channel_id = ? AND title = ''"
    ).run(feed.channelTitle, channelId);
  }
  await refreshChannelMetadata(channelId).catch((e) => {
    log.warn("channel.metadata_refresh_failed", { channelId, error: e instanceof Error ? e.message : String(e) });
  });
  await database.prepare("UPDATE channels SET last_refreshed_at = datetime('now') WHERE channel_id = ?").run(channelId);
  await notifyChannelVideos(channelId, discoveredVideoIds); if (added > 0) log.info("channel.refresh.added", { channelId, title: feed.channelTitle, added, ms: Date.now() - startedAt });
  return { added };
}

/**
 * Resolve is_short for videos that haven't been classified yet. Unknowns stay
 * NULL so automatic jobs cannot mistake them for regular videos, but network
 * retries are durably rate-limited.
 */
export async function backfillShorts(videoIds?: string[], limit = 50) {
  let rows: StoredShortCandidate[];
  if (videoIds && videoIds.length > 0) {
    const ph = videoIds.map(() => "?").join(",");
    rows = await database
      .prepare(`SELECT video_id, title, duration, short_check_attempts, short_check_next_attempt_at
                FROM videos
                WHERE is_short IS NULL AND is_private = 0 AND is_unavailable = 0 AND video_id IN (${ph})
                ORDER BY CASE WHEN short_check_next_attempt_at IS NULL OR short_check_next_attempt_at <= datetime('now') THEN 0 ELSE 1 END,
                         COALESCE(published_at, created_at) DESC
                LIMIT ?`)
      .all(...videoIds, limit) as StoredShortCandidate[];
  } else {
    rows = await database
      .prepare(`SELECT video_id, title, duration, short_check_attempts, short_check_next_attempt_at FROM videos
                WHERE is_short IS NULL
                  AND is_private = 0
                  AND is_unavailable = 0
                  AND COALESCE(published_at, created_at) >= datetime('now', ?)
                ORDER BY CASE WHEN short_check_next_attempt_at IS NULL OR short_check_next_attempt_at <= datetime('now') THEN 0 ELSE 1 END,
                         COALESCE(published_at, created_at) DESC
                LIMIT ?`)
      .all(VIDEO_MAINTENANCE_CUTOFF, limit) as StoredShortCandidate[];
  }
  let checked = 0;
  for (const r of rows) {
    try {
      const result = await resolveStoredShort(r);
      if (result.attempted) checked++;
    } catch (error) {
      if (isYouTubeRefusalError(error)) {
        log.info("video.shorts_backfill_halted", { checked, skipped: rows.length - checked });
        break;
      }
      throw error;
    }
    await Bun.sleep(120);
  }
}

interface StoredShortCandidate {
  video_id: string;
  title: string;
  duration: string | null;
  short_check_attempts: number;
  short_check_next_attempt_at: string | null;
}

const saveKnownShort = database.prepare(`
  UPDATE videos
  SET is_short = ?, short_check_next_attempt_at = NULL
  WHERE video_id = ? AND is_short IS NULL
`);

const reserveShortCheck = database.prepare(`
  UPDATE videos
  SET short_check_attempts = short_check_attempts + 1,
      short_check_attempted_at = datetime('now'),
      short_check_next_attempt_at = datetime('now', ?)
  WHERE video_id = ? AND is_short IS NULL
    AND (? = 1 OR short_check_next_attempt_at IS NULL OR short_check_next_attempt_at <= datetime('now'))
`);

const completeShortCheck = database.prepare(`
  UPDATE videos
  SET is_short = ?, short_check_next_attempt_at = NULL
  WHERE video_id = ? AND is_short IS NULL
`);

// A refused check never reached YouTube for this video: restore its schedule
// instead of letting an address-wide refusal push it back by hours.
const releaseShortCheck = database.prepare(`
  UPDATE videos
  SET short_check_attempts = ?, short_check_next_attempt_at = ?
  WHERE video_id = ? AND is_short IS NULL
`);

async function resolveStoredShort(candidate: StoredShortCandidate, force = false): Promise<{ attempted: boolean; resolved: boolean }> {
  const local = inferIsShortFromMetadata(candidate.title, candidate.duration);
  if (local !== null) {
    const resolved = (await saveKnownShort.run(local ? 1 : 0, candidate.video_id)).changes > 0;
    if (resolved) {
      log.info("video.short_checked", { videoId: candidate.video_id, isShort: local, source: "metadata" });
    }
    return { attempted: false, resolved };
  }

  const attempts = Number(candidate.short_check_attempts ?? 0) + 1;
  const retryInterval = shortCheckRetryInterval(attempts);
  const reservation = await reserveShortCheck.run(retryInterval, candidate.video_id, force ? 1 : 0);
  if (reservation.changes === 0) return { attempted: false, resolved: false };

  let short: boolean | null;
  try {
    short = await classifyIsShort(candidate.video_id, candidate.title);
  } catch (error) {
    if (isYouTubeRefusalError(error)) {
      await releaseShortCheck.run(Number(candidate.short_check_attempts ?? 0), candidate.short_check_next_attempt_at, candidate.video_id);
    }
    throw error;
  }
  const resolved = short !== null && (await completeShortCheck.run(short ? 1 : 0, candidate.video_id)).changes > 0;
  log.info("video.short_checked", {
    videoId: candidate.video_id,
    isShort: short,
    source: "youtube",
    attempt: attempts,
    nextAttemptIn: retryInterval,
  });
  return { attempted: true, resolved };
}

export interface ChannelMetadataSyncResult {
  checked: number;
  updated: number;
  dates: number;
  durations: number;
  shorts: number;
  failed: number;
  remaining: number;
}

/** Force-repair only incomplete metadata for videos already stored locally. */
export async function syncChannelMissingMetadata(channelId: string): Promise<ChannelMetadataSyncResult> {
  const rows = await database.prepare(`
    SELECT video_id, title, live_status, duration, published_at,
           published_at_approximate, is_short, short_check_attempts,
           short_check_next_attempt_at
    FROM videos
    WHERE channel_id = ? AND is_private = 0 AND is_unavailable = 0 AND (
      published_at IS NULL OR published_at = '' OR published_at_approximate = 1
      OR duration IS NULL OR duration = '' OR is_short IS NULL
    )
    ORDER BY created_at DESC, COALESCE(published_at, '1970-01-01') DESC
  `).all(channelId) as {
    video_id: string;
    title: string;
    live_status: string;
    duration: string | null;
    published_at: string | null;
    published_at_approximate: number;
    is_short: number | null;
    short_check_attempts: number;
    short_check_next_attempt_at: string | null;
  }[];

  const saveInfo = database.prepare(`
    UPDATE videos SET
      duration = CASE
        WHEN ? IS NOT NULL AND ? != '' THEN ?
        ELSE duration
      END,
      published_at = CASE
        WHEN ? IS NOT NULL AND ? != '' THEN ?
        ELSE published_at
      END,
      published_at_approximate = CASE
        WHEN ? IS NOT NULL AND ? != '' THEN 0
        ELSE published_at_approximate
      END
    WHERE video_id = ?
  `);
  const savePublishedAt = database.prepare(`
    UPDATE videos SET published_at = ?, published_at_approximate = 0
    WHERE video_id = ? AND (published_at IS NULL OR published_at = '' OR published_at_approximate = 1)
  `);
  const updatedVideos = new Set<string>();
  let dates = 0;
  let durations = 0;
  let shorts = 0;
  let failed = 0;
  const concurrency = 3;
  const cookieFallbackBudget = new MetadataCookieFallbackBudget();

  for (let offset = 0; offset < rows.length; offset += concurrency) {
    await Promise.all(rows.slice(offset, offset + concurrency).map(async (row) => {
      let rowFailed = false;
      let currentDuration = row.duration;
      const needsDate = !row.published_at || row.published_at_approximate === 1;
      const needsDuration = !row.duration && !['live', 'upcoming'].includes(row.live_status);
      if (needsDate || needsDuration) {
        try {
          const info = await fetchVideoInfo(row.video_id, { cookieFallbackBudget });
          const result = await saveInfo.run(
            needsDuration ? info.duration : null, needsDuration ? info.duration : null, needsDuration ? info.duration : null,
            needsDate ? info.publishedAt : null, needsDate ? info.publishedAt : null, needsDate ? info.publishedAt : null,
            needsDate ? info.publishedAt : null, needsDate ? info.publishedAt : null,
            row.video_id,
          );
          if (result.changes > 0) {
            if (needsDuration && info.duration) durations++;
            if (needsDate && info.publishedAt) dates++;
            if (info.duration || info.publishedAt) updatedVideos.add(row.video_id);
          }
          if (needsDuration && info.duration) currentDuration = info.duration;
        } catch {
          try {
            const publishedAt = needsDate ? await fetchVideoPublishedAt(row.video_id) : null;
            if (publishedAt && (await savePublishedAt.run(publishedAt, row.video_id)).changes > 0) {
              dates++;
              updatedVideos.add(row.video_id);
            } else if (needsDuration) {
              rowFailed = true;
            }
          } catch {
            rowFailed = true;
          }
        }
      }

      if (row.is_short == null) {
        try {
          const result = await resolveStoredShort({ ...row, duration: currentDuration }, true);
          if (result.resolved) {
            shorts++;
            updatedVideos.add(row.video_id);
          }
        } catch {
          rowFailed = true;
        }
      }
      if (rowFailed) failed++;
    }));
    if (offset + concurrency < rows.length) await Bun.sleep(180);
  }

  const remaining = (await database.prepare(`
    SELECT COUNT(*) AS count FROM videos
    WHERE channel_id = ? AND is_private = 0 AND is_unavailable = 0 AND (
      published_at IS NULL OR published_at = '' OR published_at_approximate = 1
      OR duration IS NULL OR is_short IS NULL
    )
  `).get(channelId) as { count: number }).count;
  const result = { checked: rows.length, updated: updatedVideos.size, dates, durations, shorts, failed, remaining };
  log.info("channel.metadata_sync_complete", { channelId, ...result });
  return result;
}

export async function refreshLiveStatus(channelId: string, options: { notify?: boolean; userId?: number } = {}): Promise<boolean> {
  if (isLocalChannelId(channelId)) return false;
  const activeStatusRows = () => database.prepare(
    "SELECT video_id, live_status FROM videos WHERE channel_id = ? AND live_status IN ('live', 'upcoming')"
  ).all(channelId) as Promise<StoredLiveStatus[]>;
  const before = await activeStatusRows();
  const [primaryResult, streamsResult] = await Promise.allSettled([
    fetchLiveInfo(channelId, options.userId),
    fetchChannelStreams(channelId, options.userId),
  ]);
  const rateLimit = [primaryResult, streamsResult]
    .find((result): result is PromiseRejectedResult => result.status === "rejected" && isYouTubeRateLimitError(result.reason));
  if (rateLimit) throw rateLimit.reason;
  if (primaryResult.status === "rejected" && streamsResult.status === "rejected") {
    throw new Error(`live discovery failed: ${String(primaryResult.reason)}; ${String(streamsResult.reason)}`);
  }
  const { active, canDemoteMissing } = resolveActiveLivestreams(
    primaryResult.status === "fulfilled" ? primaryResult.value : undefined,
    streamsResult.status === "fulfilled" ? streamsResult.value : undefined,
  );
  const activeIds = active.map((stream) => stream.videoId);

  // Anything previously live/upcoming on this channel that is no longer in
  // the active set becomes was_live / none, but only after an authoritative
  // discovery. A partial failure must not strip badges from sibling streams.
  if (canDemoteMissing) {
    const inactiveSql = activeIds.length > 0
      ? ` AND video_id NOT IN (${activeIds.map(() => "?").join(",")})`
      : "";
    await database.prepare(
      `UPDATE videos SET live_status = CASE live_status WHEN 'live' THEN 'was_live' ELSE 'none' END
       WHERE channel_id = ? AND live_status IN ('live', 'upcoming')${inactiveSql}`
    ).run(channelId, ...activeIds);
  }

  for (const live of active) {
    const existing = await videoExists.get(live.videoId);
    if (existing) {
      await database.prepare("UPDATE videos SET live_status = ? WHERE video_id = ?").run(live.status, live.videoId);
    } else {
      await database.prepare(
        `INSERT INTO videos (video_id, channel_id, title, thumbnail, published_at, live_status)
         VALUES (?, ?, ?, ?, datetime('now'), ?)`
      ).run(live.videoId, channelId, live.title, live.thumbnail, live.status);
      await notifyTagRuleMatches(live.videoId, await applyAutoTags(live.videoId, live.title, ""));
      await applyFilterRules(live.videoId, channelId, live.title, "");
      await applyPlaylistRulesToVideo(live.videoId);
      log.info("live.video_added", { channelId, videoId: live.videoId, status: live.status, title: live.title });
    }
  }
  const changed = liveStatusChanged(before, await activeStatusRows());
  if (changed && options.notify !== false) publishAppEventSoon("live", 1_200);
  return changed;
}

/**
 * Fetch the complete channel /videos history, which is paginated beyond the RSS feed's ~15 entries.
 * Merges scraped data with RSS data (RSS has better quality: description + published_at).
 */
export interface ChannelSyncResult {
  added: number;
  rateLimited?: boolean;
}

const channelSyncsInFlight = new Map<string, Promise<ChannelSyncResult>>();

async function runChannelSync(channelId: string, userId?: number): Promise<ChannelSyncResult> {
  const startedAt = Date.now();
  let rateLimited = false;
  // A channel page can be opened directly from a YouTube link, before it has
  // been followed or otherwise saved locally. Create an external row first so
  // the video inserts below always have their required parent channel.
  await ensureChannel.run(channelId, "", `https://www.youtube.com/channel/${channelId}`);
  await database.prepare("UPDATE channels SET full_sync_attempted_at = datetime('now') WHERE channel_id = ?").run(channelId);
  // The RSS feed is the cheapest request and the one YouTube keeps answering
  // while page scraping is refused, so store it first: new uploads surface
  // even when everything after this has to stop early.
  const feed = await fetchChannelFeed(channelId, userId).catch((error) => {
    rateLimited ||= isYouTubeRateLimitError(error);
    return { videos: [], channelTitle: "", channelId };
  });
  let { added, discoveredVideoIds } = await storeChannelFeed(channelId, feed);
  if (!rateLimited) {
    await refreshChannelMetadata(channelId, true).catch((e) => {
      rateLimited = isYouTubeRateLimitError(e);
      log.warn("channel.metadata_refresh_failed", { channelId, error: e instanceof Error ? e.message : String(e) });
    });
  }
  if (rateLimited) {
    await database.prepare("UPDATE channels SET last_refreshed_at = datetime('now') WHERE channel_id = ?").run(channelId);
    await notifyChannelVideos(channelId, discoveredVideoIds);
    return { added, rateLimited: true };
  }
  // Full histories can require many continuation requests. Keep the two tabs
  // sequential so one sync does not run parallel request chains into YouTube.
  const scraped = await fetchAllChannelVideos(channelId, userId);
  const streams = await fetchAllChannelStreams(channelId, userId);
  // A stream can occasionally also be listed in /videos. Keep one copy while
  // retaining the dedicated /streams results that are otherwise invisible.
  const scrapedVideos = [...new Map([...scraped, ...streams].map((v) => [v.videoId, v])).values()];

  const feedMap = new Map(feed.videos.map((v) => [v.videoId, v]));
  const insertOrUpdate = database.prepare(`
    INSERT INTO videos (video_id, channel_id, title, uploader_title, description, thumbnail, published_at, published_at_approximate, members_only, views, likes, duration)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(video_id) DO UPDATE SET
      title = excluded.title,
      uploader_title = COALESCE(excluded.uploader_title, videos.uploader_title),
      thumbnail = CASE WHEN TRIM(excluded.thumbnail) != '' THEN excluded.thumbnail ELSE videos.thumbnail END,
      published_at = CASE
        WHEN excluded.published_at IS NULL OR excluded.published_at = '' THEN videos.published_at
        WHEN excluded.published_at_approximate = 0 THEN excluded.published_at
        ELSE COALESCE(videos.published_at, excluded.published_at)
      END,
      published_at_approximate = CASE
        WHEN excluded.published_at IS NULL OR excluded.published_at = '' THEN videos.published_at_approximate
        WHEN excluded.published_at_approximate = 0 THEN 0
        WHEN videos.published_at IS NULL OR videos.published_at = '' THEN 1
        ELSE videos.published_at_approximate
      END,
      members_only = excluded.members_only,
      views = COALESCE(excluded.views, videos.views),
      duration = COALESCE(excluded.duration, videos.duration),
      is_private = 0,
      is_unavailable = 0,
      availability_checked_at = datetime('now')
  `);
  const markArchivedStream = database.prepare(
    "UPDATE videos SET live_status = 'was_live' WHERE video_id = ? AND live_status = 'none'"
  );

  const inheritChannelTags = database.prepare(
    "INSERT OR IGNORE INTO video_tags (video_id, tag_id, source) SELECT ?, tag_id, 'channel' FROM channel_tags WHERE channel_id = ?"
  );

  const seen = new Set<string>();

  for (const v of scrapedVideos) {
    seen.add(v.videoId);
    const isNew = !await videoExists.get(v.videoId);
    const rss = feedMap.get(v.videoId);
    const exactPublishedAt = rss?.publishedAt || null;
    const publishedAt = exactPublishedAt ?? v.publishedAt;
    await insertOrUpdate.run(
      v.videoId, channelId,
      v.title,
      rss?.title ?? null,
      rss?.description ?? "",
      rss?.thumbnail ?? v.thumbnail,
      publishedAt,
      exactPublishedAt ? 0 : publishedAt ? 1 : 0,
      v.membersOnly ? 1 : 0,
      rss?.views ?? v.viewCount,
      rss?.likes ?? null,
      v.duration || null,
    );
    if (v.isStream) {
      if (v.isLive) await database.prepare("UPDATE videos SET live_status = 'live' WHERE video_id = ?").run(v.videoId);
      else await markArchivedStream.run(v.videoId);
    }
    if (isNew) {
      await notifyTagRuleMatches(v.videoId, await applyAutoTags(v.videoId, rss?.title ?? v.title, rss?.description ?? ""));
      await applyFilterRules(v.videoId, channelId, rss?.title ?? v.title, rss?.description ?? "");
      await applyPlaylistRulesToVideo(v.videoId);
      await inheritChannelTags.run(v.videoId, channelId);
      added++; discoveredVideoIds.push(v.videoId);
      log.info("video.added", { source: "sync", channelId, videoId: v.videoId, title: rss?.title ?? v.title, publishedAt: rss?.publishedAt ?? null });
    }
  }

  // Also add RSS-only videos (not in scraped list) to get description + published_at
  for (const v of feed.videos) {
    const alreadySeen = seen.has(v.videoId);
    seen.add(v.videoId);
    if (alreadySeen) continue;
    const isNew = !await videoExists.get(v.videoId);
    await upsertVideo.run(v.videoId, channelId, v.title, v.title, v.description, v.thumbnail, v.publishedAt, v.views, v.likes);
    if (isNew) {
      await notifyTagRuleMatches(v.videoId, await applyAutoTags(v.videoId, v.title, v.description));
      await applyFilterRules(v.videoId, channelId, v.title, v.description);
      await applyPlaylistRulesToVideo(v.videoId);
      await inheritChannelTags.run(v.videoId, channelId);
      added++; discoveredVideoIds.push(v.videoId);
      log.info("video.added", { source: "rss-only", channelId, videoId: v.videoId, title: v.title, publishedAt: v.publishedAt });
    }
  }

  // Scraped videos and playlist imports carry duration metadata. Classify the
  // cheap cases now, before this full sync can trigger any later maintenance.
  await backfillShorts([...seen]);

  const availability = rateLimited
    ? { checked: 0, deleted: 0, private: 0, failed: 0, rateLimited: true }
    : await syncChannelVideoAvailability(channelId, seen, { force: true });
  rateLimited ||= availability.rateLimited;

  // Surface videos hidden in the channel's playlists — these include older
  // uploads that no longer appear in the RSS feed or /videos tab. Each
  // playlist's videos are imported (deduped) into their owning channel.
  // Throttled and capped to stay under YouTube's rate limiting (429).
  let playlistsScanned = 0;
  if (!rateLimited) {
    try {
      const allPlaylists = await preservePlaylistMedia(channelId, await fetchChannelPlaylists(channelId, true, userId));
      await saveChannelPlaylists(channelId, allPlaylists);
      await database.prepare("UPDATE channels SET playlists_json = ?, playlists_fetched_at = datetime('now'), playlists_cache_version = ? WHERE channel_id = ?")
        .run(JSON.stringify(allPlaylists), CHANNEL_PLAYLIST_CACHE_VERSION, channelId);
      const playlists = allPlaylists.slice(0, MAX_SYNC_PLAYLISTS);
      for (let i = 0; i < playlists.length; i++) {
        try {
          const r = await importPlaylistVideos(playlists[i].playlistId, false, userId);
          added += r.added;
          playlistsScanned++;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          log.warn("channel.sync.playlist_failed", { channelId, playlistId: playlists[i].playlistId, error: msg });
          // Back off entirely once YouTube starts rate-limiting us.
          if (isYouTubeRateLimitError(e)) {
            rateLimited = true;
            break;
          }
        }
        if (i < playlists.length - 1) await Bun.sleep(PLAYLIST_SYNC_DELAY_MS);
      }
    } catch (e) {
      rateLimited ||= isYouTubeRateLimitError(e);
      log.warn("channel.sync.playlists_failed", { channelId, error: e instanceof Error ? e.message : String(e) });
    }
  }

  // Playlist pages expose durations but not publication dates. Run this after
  // importing them so newly discovered videos are repaired in the same sync.
  if (!rateLimited) rateLimited = (await backfillExactPublishedDates(channelId)).rateLimited;

  // Mark a just-synced current stream immediately, rather than waiting for
  // the periodic live-status refresh before it can appear on the channel page.
  if (!rateLimited) {
    try {
      await refreshLiveStatus(channelId, { userId });
    } catch (error) {
      if (!isYouTubeRateLimitError(error)) throw error;
      rateLimited = true;
    }
  }
  if (rateLimited) {
    await database.prepare("UPDATE channels SET last_refreshed_at = datetime('now') WHERE channel_id = ?").run(channelId);
  } else {
    await database.prepare("UPDATE channels SET last_refreshed_at = datetime('now'), last_full_synced_at = datetime('now') WHERE channel_id = ?").run(channelId);
  }
  await notifyChannelVideos(channelId, discoveredVideoIds); log.info("channel.sync.complete", {
    channelId, added, rateLimited, scraped: scraped.length, streams: streams.length,
    rss: feed.videos.length, playlists: playlistsScanned,
    availabilityChecked: availability.checked, unavailable: availability.deleted,
    private: availability.private, availabilityFailed: availability.failed,
    ms: Date.now() - startedAt,
  });
  return { added, rateLimited: rateLimited || undefined };
}

/** Full sync shared by the manual button and the background scheduler. Calls
 * for the same channel coalesce instead of scraping YouTube twice in parallel. */
export function syncChannel(channelId: string, userId?: number): Promise<ChannelSyncResult> {
  const current = channelSyncsInFlight.get(channelId);
  if (current) return current;
  // Register before the first await so a background batch cannot slip in
  // between a route-level guard and this channel's initial status query.
  const task = (async () => {
    if (isLocalChannelId(channelId)) throw new Error("local channels must be scanned from their folder");
    const status = await database.prepare("SELECT manual_status FROM channels WHERE channel_id=?").get(channelId) as { manual_status: string } | null;
    if (status && status.manual_status !== "active") throw new Error(`channel sync disabled (${status.manual_status})`);
    return runChannelSync(channelId, userId);
  })().finally(() => channelSyncsInFlight.delete(channelId));
  channelSyncsInFlight.set(channelId, task);
  return task;
}

const channelRecentSyncsInFlight = new Map<string, Promise<ChannelSyncResult>>();

/** Quick counterpart of {@link syncChannel}: only the ~15 uploads the RSS feed
 * still lists, without the paginated history and playlist scans. Cheap enough
 * to run whenever a channel page is opened. */
export function syncChannelRecent(channelId: string, userId?: number): Promise<ChannelSyncResult> {
  // A full scan already fetches everything a quick pass would, so join it
  // instead of scraping the same channel twice and counting its new videos
  // (and their notifications) from both passes.
  const fullSync = channelSyncsInFlight.get(channelId);
  if (fullSync) return fullSync;
  const current = channelRecentSyncsInFlight.get(channelId);
  if (current) return current;
  // Register before the first await, for the same reason as the full sync.
  const task = (async () => {
    if (isLocalChannelId(channelId)) throw new Error("local channels must be scanned from their folder");
    const status = await database.prepare("SELECT manual_status FROM channels WHERE channel_id=?").get(channelId) as { manual_status: string } | null;
    if (status && status.manual_status !== "active") throw new Error(`channel sync disabled (${status.manual_status})`);
    // A channel page can be opened before the channel is followed or otherwise
    // saved locally, so the video inserts need their parent row to exist.
    await ensureChannel.run(channelId, "", `https://www.youtube.com/channel/${channelId}`);
    return refreshChannel(channelId, userId);
  })().finally(() => channelRecentSyncsInFlight.delete(channelId));
  channelRecentSyncsInFlight.set(channelId, task);
  return task;
}

let refreshing = false;
export const feedRefreshIsRunning = () => refreshing;
export const channelFullSyncIsRunning = () => channelSyncsInFlight.size > 0;

/**
 * Fetch and save avatar + subscriber count for a small batch of channels,
 * prioritising those not checked recently. Called on a slow background timer.
 */
export async function refreshAvatarsBatch(limit = 4) {
  if (maintenanceActive()) {
    log.info("avatars.skipped", { reason: "maintenance" });
    return 0;
  }
  if (channelSyncJobIsRunning()) {
    log.info("avatars.skipped", { reason: "channel_sync_job_in_progress" });
    return 0;
  }
  const startedAt = Date.now();
  const rows = await database
    .prepare(
      `SELECT channel_id FROM channels
       WHERE channel_id IN (SELECT channel_id FROM user_channels WHERE followed = 1)
         AND manual_status = 'active'
         AND channel_id NOT LIKE 'local:%'
         AND COALESCE(avatar_checked_at, '1970-01-01') <= datetime('now', '-7 days')
         AND COALESCE(avatar_refresh_attempted_at, '1970-01-01') <= datetime('now', '-6 hours')
       ORDER BY COALESCE(avatar_checked_at, '1970-01-01') ASC LIMIT ?`
    )
    .all(limit) as { channel_id: string }[];

  const markAttempted = database.prepare(
    "UPDATE channels SET avatar_refresh_attempted_at = datetime('now') WHERE channel_id = ?"
  );
  const saveAvatar = database.prepare(
    `UPDATE channels SET
       thumbnail = COALESCE(NULLIF(?, ''), thumbnail),
       title = COALESCE(NULLIF(?, ''), title),
       subscriber_count = COALESCE(NULLIF(?, ''), subscriber_count),
       avatar_checked_at = datetime('now'),
       avatar_refresh_attempted_at = datetime('now')
     WHERE channel_id = ?`
  );

  let succeeded = 0;
  let errors = 0;
  for (let i = 0; i < rows.length; i++) {
    const { channel_id } = rows[i];
    await markAttempted.run(channel_id);
    try {
      const about = await preserveChannelMedia(channel_id, await fetchChannelAbout(channel_id));
      await saveAvatar.run(about.avatar, about.title, about.subscriberCount, channel_id);
      succeeded++;
      log.info("channel.avatar_refreshed", { channelId: channel_id, title: about.title });
    } catch (e) {
      errors++;
      log.warn("channel.avatar_refresh_failed", { channelId: channel_id, error: e instanceof Error ? e.message : String(e) });
    }
    if (i < rows.length - 1) await Bun.sleep(5_000);
  }
  log.info("avatars.batch_complete", { selected: rows.length, succeeded, errors, ms: Date.now() - startedAt });
  return succeeded;
}

/**
 * Backfill `duration` and exact publication dates one video at a time via the
 * watch page. This is the backstop for recent items the per-channel /videos
 * scrape misses: RSS-only rows, playlist imports and external videos.
 * Automatic maintenance deliberately ignores old, long-settled rows, while
 * newly imported old videos remain eligible by their import date. Videos with
 * complete metadata are untouched. Active/upcoming live videos are skipped,
 * while completed live videos are included once YouTube exposes final data.
 * Most-recent imports are handled first so the active feed fills before the
 * tail.
 *
 * Failed fetches back off exponentially (15m, 30m, ... capped at 6h) so a
 * host whose IP YouTube bot-flags doesn't retry the same videos every cron
 * tick forever. The state is in-memory on purpose: a restart wipes it, giving
 * every video a fresh chance without any schema bookkeeping.
 */
const durationRetry = new Map<string, { attempts: number; nextAt: number }>();
const durationPlaylistRetry = new Map<string, number>();
const DURATION_RETRY_BASE_MS = 15 * 60_000;
const DURATION_RETRY_MAX_MS = 6 * 60 * 60_000;

/**
 * Repair missing durations in bulk from playlist pages before falling back to
 * one watch-page request per video. A full channel sync can discover hundreds
 * of old videos at once; repairing the playlist they came from is both much
 * faster and considerably gentler on YouTube than fetching every watch page.
 */
async function refreshPlaylistDurations(): Promise<number> {
  const now = Date.now();
  const candidates = await database.prepare(`
    SELECT cpv.playlist_id, COUNT(*) AS missing_count,
           MAX(v.created_at) AS newest_import
    FROM channel_playlist_videos cpv
    JOIN videos v ON v.video_id = cpv.video_id
    WHERE v.duration IS NULL
      AND v.is_private = 0
      AND v.is_unavailable = 0
      AND v.live_status IN ('none', 'was_live')
      AND (v.published_at >= datetime('now', ?) OR v.created_at >= datetime('now', ?))
    GROUP BY cpv.playlist_id
    ORDER BY newest_import DESC, missing_count DESC
    LIMIT 25
  `).all(VIDEO_MAINTENANCE_CUTOFF, VIDEO_MAINTENANCE_CUTOFF) as { playlist_id: string; missing_count: number }[];
  const candidate = candidates.find((row) => (durationPlaylistRetry.get(row.playlist_id) ?? 0) <= now);
  if (!candidate) return 0;

  try {
    const snapshot = await fetchPlaylistSnapshot(candidate.playlist_id, true);
    const save = database.prepare("UPDATE videos SET duration = ? WHERE video_id = ? AND (duration IS NULL OR TRIM(duration) = '')");
    let filled = 0;
    await database.transaction(async (videos: typeof snapshot.videos) => {
      for (const video of videos) {
        if (!video.duration) continue;
        const result = await save.run(video.duration, video.videoId);
        filled += result.changes;
      }
    })(snapshot.videos);

    // Avoid repeatedly downloading the same large playlist when a handful of
    // unavailable/live entries genuinely have no duration.
    durationPlaylistRetry.set(candidate.playlist_id, now + DURATION_RETRY_MAX_MS);
    log.info("playlist.duration_refresh_complete", {
      playlistId: candidate.playlist_id,
      candidates: candidate.missing_count,
      filled,
    });
    return filled;
  } catch (error) {
    durationPlaylistRetry.set(candidate.playlist_id, now + DURATION_RETRY_BASE_MS);
    log.warn("playlist.duration_refresh_failed", {
      playlistId: candidate.playlist_id,
      error: error instanceof Error ? error.message : String(error),
    });
    return 0;
  }
}

export async function refreshVideoMetadataBatch(limit = 10) {
  if (maintenanceActive()) return 0;
  if (channelSyncJobIsRunning()) {
    log.info("video.metadata_skipped", { reason: "channel_sync_job_in_progress" });
    return 0;
  }
  await refreshPlaylistDurations();
  const now = Date.now();
  const candidates = await database
    .prepare(
      `SELECT video_id, live_status FROM videos
       WHERE (duration IS NULL OR published_at IS NULL OR published_at = '' OR published_at_approximate = 1)
         AND is_private = 0 AND is_unavailable = 0
         AND live_status IN ('none', 'was_live')
         AND (published_at >= datetime('now', ?) OR created_at >= datetime('now', ?))
       ORDER BY created_at DESC, COALESCE(published_at, '1970-01-01') DESC
       LIMIT ?`
    )
    .all(VIDEO_MAINTENANCE_CUTOFF, VIDEO_MAINTENANCE_CUTOFF, limit * 3) as { video_id: string; live_status: string }[];
  const rows = candidates
    .filter((r) => (durationRetry.get(r.video_id)?.nextAt ?? 0) <= now)
    .slice(0, limit);
  if (rows.length === 0) return;

  const save = database.prepare("UPDATE videos SET duration = ? WHERE video_id = ? AND duration IS NULL");
  const savePublishedAt = database.prepare(`
    UPDATE videos SET published_at = ?, published_at_approximate = 0
    WHERE video_id = ? AND (published_at IS NULL OR published_at = '' OR published_at_approximate = 1)
  `);
  // The fetch succeeded but the video genuinely has no fixed length (e.g. a
  // live/premiere/members video): write an empty string so it reads as
  // "checked, none" and isn't retried every cron tick. Transient fetch errors
  // are left NULL on purpose so they get another chance later.
  const markNone = database.prepare("UPDATE videos SET duration = '' WHERE video_id = ? AND duration IS NULL");

  let durationsFilled = 0;
  let datesFilled = 0;
  let checked = 0;
  let skipped = 0;
  const cookieFallbackBudget = new MetadataCookieFallbackBudget();
  for (let i = 0; i < rows.length; i++) {
    const { video_id, live_status } = rows[i];
    try {
      const info = await fetchVideoInfo(video_id, { cookieFallbackBudget });
      checked++;
      durationRetry.delete(video_id);
      if (info.duration) {
        await save.run(info.duration, video_id);
        durationsFilled++;
      } else if (live_status === "none") {
        await markNone.run(video_id);
      }
      if (info.publishedAt) datesFilled += (await savePublishedAt.run(info.publishedAt, video_id)).changes;
    } catch (e) {
      if (isYouTubeRefusalError(e)) {
        skipped = rows.length - i;
        log.info("video.metadata_halted", { checked, skipped });
        break;
      }
      checked++;
      if (isPrivateVideoError(e)) {
        durationRetry.delete(video_id);
        await database.prepare(`
          UPDATE videos SET is_private = 1, duration = COALESCE(duration, ''),
            chapters_json = COALESCE(chapters_json, '[]'),
            chapters_fetched_at = datetime('now'), creators_fetched_at = datetime('now')
          WHERE video_id = ?
        `).run(video_id);
        await database.prepare(`
          UPDATE downloads SET status = 'deleted', error = NULL, priority = 0,
            finished_at = datetime('now')
          WHERE video_id = ? AND status != 'done'
        `).run(video_id);
        log.info("video.marked_private", { videoId: video_id, source: "metadata" });
        continue;
      }
      // Restricted videos may withhold player details while still exposing a
      // publication date in the watch-page metadata.
      try {
        const publishedAt = await fetchVideoPublishedAt(video_id);
        if (publishedAt) {
          datesFilled += (await savePublishedAt.run(publishedAt, video_id)).changes;
          durationRetry.delete(video_id);
          continue;
        }
      } catch {
        // Fall through to the normal transient-error retry.
      }
      const attempts = (durationRetry.get(video_id)?.attempts ?? 0) + 1;
      const delayMs = Math.min(DURATION_RETRY_BASE_MS * 2 ** (attempts - 1), DURATION_RETRY_MAX_MS);
      durationRetry.set(video_id, { attempts, nextAt: Date.now() + delayMs });
      log.warn("video.metadata_failed", {
        videoId: video_id,
        error: e instanceof Error ? e.message : String(e),
        attempts,
        retryInMin: Math.round(delayMs / 60_000),
      });
    }
    if (i < rows.length - 1) await Bun.sleep(800);
  }
  log.info("video.metadata_batch", { checked, skipped, durationsFilled, datesFilled });
}

// Imported (Takeout) videos land on a placeholder channel with an empty title;
// this fills their real metadata one polite batch at a time. Transient failures
// back off in memory so removed/private videos don't get hammered every tick.
const importRetry = new Map<string, { attempts: number; nextAt: number }>();
const IMPORT_RETRY_BASE_MS = 5 * 60_000;
const IMPORT_RETRY_MAX_MS = 6 * 60 * 60_000;

const enrichImportedVideo = database.prepare(`
  UPDATE videos SET
    channel_id = ?, title = ?, uploader_title = ?, description = ?, thumbnail = ?,
    published_at = COALESCE(?, published_at), duration = ?, views = COALESCE(?, views)
  WHERE video_id = ?
`);

export async function backfillImportedVideos(limit = 15) {
  if (maintenanceActive()) return 0;
  if (channelSyncJobIsRunning()) {
    log.info("import.enrich_skipped", { reason: "channel_sync_job_in_progress" });
    return 0;
  }
  const now = Date.now();
  // Anything still parked on the placeholder channel needs enrichment, even
  // when the export supplied a title (history entries). Playlist members and
  // titleless videos first — a titled history row is already presentable.
  const candidates = await database.prepare(`
    SELECT video_id FROM videos
    WHERE channel_id = ? AND is_private = 0 AND is_unavailable = 0
    ORDER BY (video_id IN (SELECT video_id FROM user_playlist_videos)) DESC,
             (title IS NULL OR title = '') DESC, created_at ASC
    LIMIT ?
  `).all(IMPORTED_CHANNEL_ID, limit * 3) as { video_id: string }[];
  const rows = candidates.filter((r) => (importRetry.get(r.video_id)?.nextAt ?? 0) <= now).slice(0, limit);
  if (rows.length === 0) return;

  let enriched = 0;
  let checked = 0;
  let skipped = 0;
  const cookieFallbackBudget = new MetadataCookieFallbackBudget();
  for (let i = 0; i < rows.length; i++) {
    const videoId = rows[i].video_id;
    try {
      const info = await fetchVideoInfo(videoId, { cookieFallbackBudget });
      checked++;
      // Without an owner the row would stay on the placeholder channel and be
      // re-picked every tick; back off like a failure instead.
      if (!info.channelId) throw new Error("video info has no channelId");
      importRetry.delete(videoId);
      const channelId = info.channelId;
      await ensureChannel.run(channelId, info.channelTitle, `https://www.youtube.com/channel/${channelId}`);
      await enrichImportedVideo.run(
        channelId,
        info.title,
        info.uploaderTitle,
        info.description,
        info.thumbnail,
        info.publishedAt || null,
        info.duration || null,
        info.viewCount ?? null,
        videoId,
      );
      enriched++;
    } catch (e) {
      if (isYouTubeRefusalError(e)) {
        skipped = rows.length - i;
        log.info("import.enrich_halted", { checked, skipped });
        break;
      }
      checked++;
      if (isPrivateVideoError(e)) {
        importRetry.delete(videoId);
        await database.prepare(`
          UPDATE videos SET is_private = 1, duration = COALESCE(duration, ''),
            chapters_json = COALESCE(chapters_json, '[]'),
            chapters_fetched_at = datetime('now'), creators_fetched_at = datetime('now')
          WHERE video_id = ?
        `).run(videoId);
        await database.prepare(`
          UPDATE downloads SET status = 'deleted', error = NULL, priority = 0,
            finished_at = datetime('now')
          WHERE video_id = ? AND status != 'done'
        `).run(videoId);
        log.info("video.marked_private", { videoId, source: "import" });
        continue;
      }
      if (isDeletedVideoError(e)) {
        // Deleted videos never come back; retrying spends several requests each time.
        importRetry.delete(videoId);
        await database.prepare("UPDATE videos SET is_unavailable = 1, is_short = NULL WHERE video_id = ?").run(videoId);
        await database.prepare(`
          UPDATE downloads SET status = 'deleted', error = NULL, priority = 0,
            finished_at = datetime('now')
          WHERE video_id = ? AND status != 'done'
        `).run(videoId);
        log.info("video.marked_unavailable", { videoId, source: "import" });
        continue;
      }
      const attempts = (importRetry.get(videoId)?.attempts ?? 0) + 1;
      const delayMs = Math.min(IMPORT_RETRY_BASE_MS * 2 ** (attempts - 1), IMPORT_RETRY_MAX_MS);
      importRetry.set(videoId, { attempts, nextAt: Date.now() + delayMs });
      log.warn("import.enrich_failed", { videoId, error: e instanceof Error ? e.message : String(e), attempts });
    }
    if (i < rows.length - 1) await Bun.sleep(800);
  }
  log.info("import.enrich_batch", { checked, skipped, enriched });
}

export async function refreshAll(options: { force?: boolean; manualOnly?: boolean } = {}): Promise<{ channels: number; added: number; errors: string[] }> {
  if (maintenanceActive()) {
    log.info("refresh.skipped", { reason: "maintenance" });
    return { channels: 0, added: 0, errors: [] };
  }
  if (refreshing) {
    log.warn("refresh.skipped", { reason: "already_in_progress" });
    return { channels: 0, added: 0, errors: ["refresh already in progress"] };
  }
  if (channelSyncJobIsRunning()) {
    log.info("refresh.skipped", { reason: "channel_sync_job_in_progress" });
    return { channels: 0, added: 0, errors: ["channel sync in progress"] };
  }
  const releaseMutation = beginMutation();
  if (!releaseMutation) return { channels: 0, added: 0, errors: [] };
  refreshing = true;
  const startedAt = Date.now();
  try {
    // Any channel at least one profile follows. A channel followed by several
    // profiles is fetched once here (dedup), then surfaces in each feed.
    const selected = selectRefreshBatch(await feedRefreshCandidates(), adaptiveRefreshOptions(options.force));
    const channels = options.manualOnly ? selected.filter((channel) => channel.reason === "manual") : selected;
    log.info("refresh.start", {
      channels: channels.length,
      manual: channels.filter((channel) => channel.reason === "manual").length,
      adaptive: channels.filter((channel) => channel.reason === "adaptive").length,
      fairness: channels.filter((channel) => channel.reason === "fairness").length,
      force: Boolean(options.force),
      manualOnly: Boolean(options.manualOnly),
      followedByStatus: await followedChannelStatusCounts(),
      selection: channels.map((channel) => ({
        channelId: channel.channelId,
        reason: channel.reason,
        latestUploadAt: channel.publishedAt[0] ?? null,
        cadenceHours: (() => {
          const cadence = estimateUploadCadenceMs(channel.publishedAt);
          return cadence === null ? null : Math.round(cadence / 360_000) / 10;
        })(),
        targetIntervalMin: Math.round(channel.targetIntervalMs / 60_000),
        overdueRatio: Number.isFinite(channel.overdueRatio) ? Math.round(channel.overdueRatio * 100) / 100 : null,
      })),
    });
    const markAttempted = database.prepare("UPDATE channels SET feed_refresh_attempted_at = datetime('now') WHERE channel_id = ?");
    const markSucceeded = database.prepare("UPDATE channels SET feed_refresh_failures = 0 WHERE channel_id = ?");
    const markFailed = database.prepare("UPDATE channels SET feed_refresh_failures = feed_refresh_failures + 1 WHERE channel_id = ?");
    let added = 0;
    let liveChanged = false;
    // Page requests are refused independently of the RSS feed. After the first
    // refusal the rest of the batch still runs on RSS alone.
    let liveStatusPaused = false;
    const errors: string[] = [];
    for (let index = 0; index < channels.length; index++) {
      const channel = channels[index];
      const channelId = channel.channelId;
      try {
        const r = await refreshChannel(channelId);
        added += r.added;
        await markAttempted.run(channelId);
        if (!liveStatusPaused) {
          try {
            if (await refreshLiveStatus(channelId, { notify: false })) liveChanged = true;
          } catch (liveError) {
            if (!isYouTubeRefusalError(liveError)) throw liveError;
            liveStatusPaused = true;
            log.warn("refresh.live_status_paused", { channelId, error: liveError instanceof Error ? liveError.message : String(liveError) });
          }
        }
        await markSucceeded.run(channelId);
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        errors.push(`${channelId}: ${error}`);
        // YouTube refusing this address says nothing about the channel: leave
        // its failure count and scheduled slot untouched so it is retried.
        if (isYouTubeRefusalError(e)) {
          log.warn("refresh.halted", { reason: "youtube_rate_limit", error, remaining: channels.length - index });
          break;
        }
        await markAttempted.run(channelId);
        await markFailed.run(channelId);
        log.error("channel.refresh_failed", { channelId, error });
      }
      await Bun.sleep(1500);
    }
    // Resolve any remaining unchecked videos (e.g. rows from before the
    // shorts column existed).
    if (!options.manualOnly) await backfillShorts();
    if (liveChanged) publishAppEventSoon("live", 1_200);
    log.info("refresh.complete", { channels: channels.length, added, errors: errors.length, ms: Date.now() - startedAt });
    return { channels: channels.length, added, errors };
  } finally {
    refreshing = false;
    releaseMutation();
  }
}

let liveRefreshing = false;
export const liveStatusRefreshIsRunning = () => liveRefreshing;

// Every check costs two page requests, so only channels with something live or
// upcoming are checked on every run. New streams on other channels also show up
// in their RSS feeds; these slower passes only catch what the feed misses.
const LIVE_CHECK_INTERVAL_MS = [0, 30 * 60_000, 3 * 60 * 60_000] as const;
const liveCheckedAt = new Map<string, number>();

/** Whether a channel of this priority is due; unseen channels get a random phase so a restart does not check everyone at once. */
function liveCheckDue(channelId: string, priority: number, now: number): boolean {
  const interval = LIVE_CHECK_INTERVAL_MS[priority] ?? LIVE_CHECK_INTERVAL_MS[2];
  if (interval === 0) return true;
  let checkedAt = liveCheckedAt.get(channelId);
  if (checkedAt === undefined) {
    checkedAt = now - Math.random() * interval;
    liveCheckedAt.set(channelId, checkedAt);
  }
  return now - checkedAt >= interval;
}

/**
 * Check live status of followed channels. Runs on a short interval independent
 * of the full feed refresh: channels currently live or upcoming every run, the
 * ones that streamed before and everyone else on slower rotations.
 */
export async function refreshAllLiveStatuses(): Promise<void> {
  if (maintenanceActive()) {
    log.info("live.refresh_skipped", { reason: "maintenance" });
    return;
  }
  if (liveRefreshing) {
    log.info("live.refresh_skipped", { reason: "already_in_progress" });
    return;
  }
  if (channelSyncJobIsRunning()) {
    log.info("live.refresh_skipped", { reason: "channel_sync_job_in_progress" });
    return;
  }
  const releaseMutation = beginMutation();
  if (!releaseMutation) return;
  liveRefreshing = true;
  const startedAt = Date.now();
  try {
    // Prioritise channels that are already live/upcoming so we keep them
    // up-to-date, then channels that have ever gone live (was_live), then rest.
    const channels = await database.prepare(`
      SELECT DISTINCT c.channel_id,
        CASE
          WHEN EXISTS (SELECT 1 FROM videos v WHERE v.channel_id = c.channel_id AND v.live_status IN ('live','upcoming')) THEN 0
          WHEN EXISTS (SELECT 1 FROM videos v WHERE v.channel_id = c.channel_id AND v.live_status = 'was_live') THEN 1
          ELSE 2
        END AS priority
      FROM channels c
      WHERE c.channel_id IN (SELECT channel_id FROM user_channels WHERE followed = 1)
        AND c.external = 0
        AND c.manual_status = 'active'
        AND c.channel_id NOT LIKE 'local:%'
      ORDER BY priority ASC, c.channel_id ASC
    `).all() as { channel_id: string; priority: number }[];
    const due = channels.filter((channel) => liveCheckDue(channel.channel_id, channel.priority, startedAt));

    log.info("live.refresh_start", { channels: channels.length, due: due.length });
    let errors = 0;
    let changed = false;
    for (const { channel_id } of due) {
      try {
        if (await refreshLiveStatus(channel_id, { notify: false })) changed = true;
        liveCheckedAt.set(channel_id, Date.now());
      } catch (e) {
        errors++;
        log.error("live.refresh_failed", { channelId: channel_id, error: e instanceof Error ? e.message : String(e) });
        if (isYouTubeRateLimitError(e)) {
          log.warn("live.refresh_halted", { reason: "youtube_rate_limit" });
          break;
        }
      }
      await Bun.sleep(800);
    }
    if (changed) publishAppEventSoon("live", 1_200);
    log.info("live.refresh_complete", { channels: channels.length, errors, ms: Date.now() - startedAt });
  } finally {
    liveRefreshing = false;
    releaseMutation();
  }
}
