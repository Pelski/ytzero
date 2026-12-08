import { database } from "./database";
import { summarizeCompletion } from "./insightMetrics";
import { parseDurationSeconds } from "./downloadRules";
import { addCalendarDays, configuredTimeZone, utcSqlTimestamp, zonedDateTimeToUtc, zonedDayHour } from "./timeZone";

export const INSIGHT_RANGES = [7, 30, 90, 365] as const;

/** Watching at least this share of a video counts as finishing it. */
const COMPLETED_PROGRESS = 0.9;
const LENGTH_BUCKETS = [
  { key: "short", max: 10 * 60 },
  { key: "medium", max: 30 * 60 },
  { key: "long", max: 60 * 60 },
  { key: "marathon", max: Number.POSITIVE_INFINITY },
] as const;

type WatchRow = {
  user_id: number;
  video_id: string;
  day: string;
  hour: number;
  seconds: number;
  channel_id: string;
  channel_title: string;
  channel_thumbnail: string;
  is_short: number | null;
  live_status: string;
  duration: string | null;
  watch_position: number | null;
  watch_duration: number | null;
  watched: number | null;
};

type UserRow = {
  id: number;
  name: string;
  avatar: string;
  avatar_color: string;
  is_child: number;
};

type TagHourRow = {
  user_id: number;
  tag_name: string;
  tag_color: string;
  hour: number;
  seconds: number;
};

type FollowedChannelRow = {
  channel_id: string;
  title: string;
  thumbnail: string;
  published: number;
  watched: number;
};

const round = (value: number) => Math.round(value);

function weekdayIndex(day: string): number {
  const date = new Date(`${day}T12:00:00Z`);
  return (date.getUTCDay() + 6) % 7; // Monday = 0
}

function addToMap<K>(map: Map<K, number>, key: K, seconds: number) {
  map.set(key, (map.get(key) ?? 0) + seconds);
}

function storedTimestampDate(value: string): Date {
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`);
}

function profileAvatar(user: UserRow): string {
  return user.avatar ? `/api/profiles/${user.id}/avatar?v=${encodeURIComponent(user.avatar)}` : "";
}

/** Progress through one video, or null when neither a finish nor a position is known. */
function videoProgress(row: WatchRow): number | null {
  if (row.watched === 1) return 1;
  if (row.watch_position == null || row.watch_duration == null || row.watch_duration <= 30) return null;
  return Math.max(0, Math.min(1, row.watch_position / row.watch_duration));
}

function longestRun(days: string[], activeDays: Set<string>): number {
  let longest = 0;
  let current = 0;
  for (const day of days) {
    current = activeDays.has(day) ? current + 1 : 0;
    longest = Math.max(longest, current);
  }
  return longest;
}

export async function buildHouseholdInsights(days: number, profileId: number | null) {
  if (!INSIGHT_RANGES.includes(days as (typeof INSIGHT_RANGES)[number])) days = 30;
  const users = await database.prepare(
    "SELECT id, name, avatar, avatar_color, is_child FROM users ORDER BY sort_order ASC, id ASC"
  ).all() as UserRow[];
  if (profileId != null && !users.some((user) => user.id === profileId)) throw new Error("profile not found");

  const timeZone = configuredTimeZone();
  // Resolving the zoned date is costly; derive every day of the range from one lookup.
  const today = zonedDayHour(new Date(), timeZone).day;
  const localDay = (offsetDays = 0) => addCalendarDays(today, offsetDays);
  const rangeStart = localDay(-days + 1);
  const rangeStartInstant = zonedDateTimeToUtc(rangeStart, 0, 0, 0, timeZone);
  const rangeStartUtc = utcSqlTimestamp(rangeStartInstant);
  const scoped = (column: string) => profileId == null ? "" : ` AND ${column} = ?`;
  const withProfile = (...params: (string | number)[]) => profileId == null ? params : [...params, profileId];

  // Every per-video statistic derives from this one pass over the playback log,
  // which is keyed by (user_id, day) and only covers the selected range.
  const rows = await database.prepare(`
    SELECT w.user_id, w.video_id, w.day, w.hour, w.seconds,
           v.channel_id, v.is_short, v.live_status, v.duration,
           uv.watch_position, uv.watch_duration, uv.watched,
           COALESCE(c.custom_title, c.title) AS channel_title, c.thumbnail AS channel_thumbnail
    FROM watch_time_log w
    JOIN videos v ON v.video_id = w.video_id
    JOIN channels c ON c.channel_id = v.channel_id
    LEFT JOIN user_videos uv ON uv.user_id = w.user_id AND uv.video_id = w.video_id
    WHERE w.day >= ?${scoped("w.user_id")}
  `).all(...withProfile(rangeStart)) as WatchRow[];

  const previous = await database.prepare(`
    SELECT COALESCE(SUM(w.seconds), 0) AS seconds
    FROM watch_time_log w
    WHERE w.day >= ? AND w.day < ?${scoped("w.user_id")}
  `).get(...withProfile(localDay(-days * 2 + 1), rangeStart)) as { seconds: number };

  // Tag time is snapshotted at playback time, so renamed or reassigned tags
  // keep their history and a video with several tags counts toward each.
  const tagHourRows = await database.prepare(`
    SELECT user_id, tag_name, tag_color, hour, SUM(seconds) AS seconds
    FROM watch_tag_time_log
    WHERE day >= ?${scoped("user_id")}
    GROUP BY user_id, tag_id, hour
  `).all(...withProfile(rangeStart)) as TagHourRow[];

  const totalSeconds = rows.reduce((sum, row) => sum + row.seconds, 0);
  const daysMap = new Map<string, number>();
  const heatmap = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    hours: Array.from({ length: 24 }, (_, hour) => ({ hour, seconds: 0 })),
  }));
  const hourTotals = Array<number>(24).fill(0);
  const timeOfDay = { night: 0, morning: 0, afternoon: 0, evening: 0 };
  const content = {
    regular: { seconds: 0, videos: new Set<string>() },
    shorts: { seconds: 0, videos: new Set<string>() },
    live: { seconds: 0, videos: new Set<string>() },
  };
  const profileSeconds = new Map<number, number>();
  const profileVideos = new Map<number, Set<string>>();
  const profileChannels = new Map<number, Map<string, number>>();
  const channelMap = new Map<string, {
    channel_id: string; title: string; thumbnail: string; seconds: number;
    videos: Set<string>; days: Set<string>;
  }>();
  // One entry per profile and video: completion and length are per viewing, not per heartbeat.
  const viewings = new Map<string, { row: WatchRow; seconds: number }>();

  for (const row of rows) {
    addToMap(daysMap, row.day, row.seconds);
    heatmap[weekdayIndex(row.day)].hours[row.hour].seconds += row.seconds;
    hourTotals[row.hour] += row.seconds;
    if (row.hour < 5) timeOfDay.night += row.seconds;
    else if (row.hour < 12) timeOfDay.morning += row.seconds;
    else if (row.hour < 17) timeOfDay.afternoon += row.seconds;
    else timeOfDay.evening += row.seconds;

    const kind = row.live_status !== "none" ? content.live : row.is_short === 1 ? content.shorts : content.regular;
    kind.seconds += row.seconds;
    kind.videos.add(row.video_id);

    addToMap(profileSeconds, row.user_id, row.seconds);
    if (!profileVideos.has(row.user_id)) profileVideos.set(row.user_id, new Set());
    profileVideos.get(row.user_id)!.add(row.video_id);
    if (!profileChannels.has(row.user_id)) profileChannels.set(row.user_id, new Map());
    addToMap(profileChannels.get(row.user_id)!, row.channel_id, row.seconds);

    let channel = channelMap.get(row.channel_id);
    if (!channel) {
      channel = {
        channel_id: row.channel_id, title: row.channel_title, thumbnail: row.channel_thumbnail,
        seconds: 0, videos: new Set(), days: new Set(),
      };
      channelMap.set(row.channel_id, channel);
    }
    channel.seconds += row.seconds;
    channel.videos.add(row.video_id);
    channel.days.add(row.day);

    const viewingKey = `${row.user_id}:${row.video_id}`;
    const viewing = viewings.get(viewingKey);
    if (viewing) viewing.seconds += row.seconds;
    else viewings.set(viewingKey, { row, seconds: row.seconds });
  }

  const progressByViewing = [...viewings.values()].map(({ row, seconds }) => ({ row, seconds, progress: videoProgress(row) }));
  const knownProgress = progressByViewing.flatMap((item) => item.progress == null ? [] : [item.progress]);
  const completion = summarizeCompletion(knownProgress);
  const completedByChannel = new Map<string, number>();
  for (const item of progressByViewing) {
    if ((item.progress ?? 0) >= COMPLETED_PROGRESS) addToMap(completedByChannel, item.row.channel_id, 1);
  }

  const lengths = LENGTH_BUCKETS.map((bucket) => ({ key: bucket.key, videos: 0, seconds: 0, progressSum: 0, progressCount: 0 }));
  for (const item of progressByViewing) {
    if (item.row.live_status !== "none" || item.row.is_short === 1) continue;
    const duration = parseDurationSeconds(item.row.duration) ?? item.row.watch_duration;
    if (!duration || duration <= 0) continue;
    const bucket = lengths[LENGTH_BUCKETS.findIndex((candidate) => duration < candidate.max)];
    bucket.videos += 1;
    bucket.seconds += item.seconds;
    if (item.progress != null) {
      bucket.progressSum += item.progress;
      bucket.progressCount += 1;
    }
  }

  // First and last watch per channel. Joining followed channels inside this
  // aggregate makes SQLite walk every followed video, so it stays separate.
  const channelHistory = new Map((await database.prepare(`
    SELECT v.channel_id, MIN(h.watched_at) AS first_watched_at, MAX(h.watched_at) AS last_watched_at
    FROM history h
    JOIN videos v ON v.video_id = h.video_id
    WHERE 1 = 1${scoped("h.user_id")}
    GROUP BY v.channel_id
  `).all(...withProfile()) as { channel_id: string; first_watched_at: string; last_watched_at: string }[])
    .map((row) => [row.channel_id, row]));
  const historyDay = (value: string) => zonedDayHour(storedTimestampDate(value), timeZone).day;

  // Followed channels: how much of what they published in the range was
  // actually watched, and which ones are no longer watched at all.
  const followedRows = await database.prepare(`
    WITH followed AS (
      SELECT DISTINCT channel_id FROM user_channels WHERE followed = 1${scoped("user_id")}
    ),
    published_counts AS (
      SELECT v.channel_id, COUNT(*) AS published,
             SUM(EXISTS (
               SELECT 1 FROM user_videos uv
               WHERE uv.video_id = v.video_id AND uv.watched = 1${scoped("uv.user_id")}
             )) AS watched
      FROM followed f
      JOIN videos v ON v.channel_id = f.channel_id
      WHERE v.published_at >= ? AND v.is_private = 0 AND v.is_unavailable = 0
        AND v.is_short IS NOT 1 AND v.live_status IN ('none', 'was_live')
      GROUP BY v.channel_id
    )
    SELECT f.channel_id, COALESCE(c.custom_title, c.title) AS title, c.thumbnail,
           COALESCE(pc.published, 0) AS published, COALESCE(pc.watched, 0) AS watched
    FROM followed f
    JOIN channels c ON c.channel_id = f.channel_id
    LEFT JOIN published_counts pc ON pc.channel_id = f.channel_id
  `).all(...[
    ...(profileId == null ? [] : [profileId, profileId]),
    rangeStartInstant.toISOString(),
  ]) as FollowedChannelRow[];
  const followedIds = new Set(followedRows.map((row) => row.channel_id));
  const unwatchedChannels = followedRows
    .map((row) => ({ row, lastWatchedAt: channelHistory.get(row.channel_id)?.last_watched_at ?? "" }))
    // Marking a video watched without playing it still counts as watching the channel.
    .filter(({ row, lastWatchedAt }) => row.published >= 2 && !channelMap.has(row.channel_id) && lastWatchedAt < rangeStartUtc)
    .sort((a, b) => b.row.published - a.row.published || a.lastWatchedAt.localeCompare(b.lastWatchedAt))
    .slice(0, 8)
    .map(({ row, lastWatchedAt }) => ({
      channel_id: row.channel_id,
      title: row.title,
      thumbnail: row.thumbnail,
      published: row.published,
      last_watched_day: lastWatchedAt ? historyDay(lastWatchedAt) : null,
    }));

  // A channel is a discovery when its first ever watch falls inside the range.
  const discoveries = [...channelHistory.values()]
    .flatMap((row) => {
      const channel = channelMap.get(row.channel_id);
      if (!channel || row.first_watched_at < rangeStartUtc) return [];
      return [{
        channel_id: row.channel_id,
        title: channel.title,
        thumbnail: channel.thumbnail,
        first_day: historyDay(row.first_watched_at),
        seconds: round(channel.seconds),
        followed: followedIds.has(row.channel_id),
      }];
    })
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 6);

  const planning = await database.prepare(`
    SELECT COUNT(DISTINCT s.user_id || ':' || s.video_id) AS scheduled,
           COUNT(DISTINCT CASE WHEN uv.watched = 1 THEN s.user_id || ':' || s.video_id END) AS watched,
           COUNT(DISTINCT CASE WHEN uv.status = 'queued' AND uv.watched IS NOT 1 THEN s.user_id || ':' || s.video_id END) AS still_planned
    FROM scheduling_event_log s
    LEFT JOIN user_videos uv ON uv.user_id = s.user_id AND uv.video_id = s.video_id
    WHERE s.local_day >= ?${scoped("s.user_id")}
  `).get(...withProfile(rangeStart)) as { scheduled: number; watched: number; still_planned: number };

  const sponsorblockCategories = await database.prepare(`
    SELECT category, SUM(skipped_seconds) AS seconds, COUNT(*) AS skip_count
    FROM sponsorblock_skip_log
    WHERE day >= ?${scoped("user_id")}
    GROUP BY category
    ORDER BY seconds DESC
  `).all(...withProfile(rangeStart)) as { category: string; seconds: number; skip_count: number }[];

  const tagMap = new Map<string, { name: string; color: string; hours: number[] }>();
  const profileTags = new Map<number, Map<string, { name: string; color: string; seconds: number }>>();
  for (const row of tagHourRows) {
    const key = row.tag_name.toLocaleLowerCase();
    let tag = tagMap.get(key);
    if (!tag) {
      tag = { name: row.tag_name, color: row.tag_color, hours: Array<number>(24).fill(0) };
      tagMap.set(key, tag);
    }
    tag.hours[row.hour] += row.seconds;
    if (!profileTags.has(row.user_id)) profileTags.set(row.user_id, new Map());
    const own = profileTags.get(row.user_id)!;
    const ownTag = own.get(key) ?? { name: row.tag_name, color: row.tag_color, seconds: 0 };
    ownTag.seconds += row.seconds;
    own.set(key, ownTag);
  }
  const tags = [...tagMap.values()]
    .map((tag) => {
      const seconds = tag.hours.reduce((sum, value) => sum + value, 0);
      const peakHour = tag.hours.reduce((best, value, hour) => value > tag.hours[best] ? hour : best, 0);
      return {
        name: tag.name,
        color: tag.color,
        seconds: round(seconds),
        share: totalSeconds > 0 ? Math.min(1, seconds / totalSeconds) : 0,
        peak_hour: seconds > 0 ? peakHour : null,
      };
    })
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 10);

  const channels = [...channelMap.values()]
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 10)
    .map((channel) => ({
      channel_id: channel.channel_id,
      title: channel.title,
      thumbnail: channel.thumbnail,
      seconds: round(channel.seconds),
      share: totalSeconds > 0 ? channel.seconds / totalSeconds : 0,
      videos: channel.videos.size,
      completed: completedByChannel.get(channel.channel_id) ?? 0,
      active_days: channel.days.size,
      followed: followedIds.has(channel.channel_id),
    }));

  const profiles = profileId != null ? [] : users
    .filter((user) => (profileSeconds.get(user.id) ?? 0) > 0)
    .map((user) => {
      const seconds = profileSeconds.get(user.id) ?? 0;
      const topChannelId = [...(profileChannels.get(user.id)?.entries() ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0];
      const topTag = [...(profileTags.get(user.id)?.values() ?? [])].sort((a, b) => b.seconds - a.seconds)[0];
      return {
        id: user.id,
        name: user.name,
        avatar: profileAvatar(user),
        avatar_color: user.avatar_color,
        is_child: user.is_child === 1,
        seconds: round(seconds),
        share: totalSeconds > 0 ? seconds / totalSeconds : 0,
        videos: profileVideos.get(user.id)?.size ?? 0,
        top_channel: topChannelId ? { channel_id: topChannelId, title: channelMap.get(topChannelId)?.title ?? "" } : null,
        top_tag: topTag ? { name: topTag.name, color: topTag.color } : null,
      };
    })
    .sort((a, b) => b.seconds - a.seconds);

  const dayList = Array.from({ length: days }, (_, index) => localDay(index - days + 1));
  const daily = dayList.map((day) => ({ day, seconds: round(daysMap.get(day) ?? 0) }));
  const activeDaySet = new Set([...daysMap.entries()].filter(([, seconds]) => seconds > 0).map(([day]) => day));
  let streakDays = 0;
  let cursorOffset = activeDaySet.has(localDay()) ? 0 : activeDaySet.has(localDay(-1)) ? -1 : Number.NaN;
  while (Number.isFinite(cursorOffset) && activeDaySet.has(localDay(cursorOffset))) {
    streakDays += 1;
    cursorOffset -= 1;
  }

  const peakHour = totalSeconds > 0 ? hourTotals.reduce((best, value, hour) => value > hourTotals[best] ? hour : best, 0) : null;
  const weekdayTotals = heatmap.map((day) => day.hours.reduce((sum, hour) => sum + hour.seconds, 0));
  const peakWeekday = totalSeconds > 0 ? weekdayTotals.reduce((best, value, weekday) => value > weekdayTotals[best] ? weekday : best, 0) : null;
  const previousSeconds = previous.seconds ?? 0;
  const publishedTotal = followedRows.reduce((sum, row) => sum + row.published, 0);
  const publishedWatched = followedRows.reduce((sum, row) => sum + row.watched, 0);

  return {
    range: { days, from: daily[0].day, to: daily[daily.length - 1].day },
    scope: { profile_id: profileId },
    available_profiles: users.map((user) => ({
      id: user.id,
      name: user.name,
      avatar: profileAvatar(user),
      avatar_color: user.avatar_color,
      is_child: user.is_child === 1,
    })),
    summary: {
      total_seconds: round(totalSeconds),
      previous_seconds: round(previousSeconds),
      change_percent: previousSeconds > 0 ? Math.round(((totalSeconds - previousSeconds) / previousSeconds) * 100) : null,
      daily_average_seconds: round(totalSeconds / days),
      active_day_average_seconds: activeDaySet.size > 0 ? round(totalSeconds / activeDaySet.size) : 0,
      active_days: activeDaySet.size,
      streak_days: streakDays,
      longest_streak_days: longestRun(dayList, activeDaySet),
      videos_started: viewings.size,
      videos_completed: completion.completed,
      average_completion_percent: completion.average_percent,
      sponsorblock_saved_seconds: round(sponsorblockCategories.reduce((sum, item) => sum + item.seconds, 0)),
      sponsorblock_skips: sponsorblockCategories.reduce((sum, item) => sum + item.skip_count, 0),
    },
    daily,
    heatmap: heatmap.map((day) => ({
      weekday: day.weekday,
      hours: day.hours.map((hour) => ({ ...hour, seconds: round(hour.seconds) })),
    })),
    peak: { hour: peakHour, weekday: peakWeekday },
    time_of_day: Object.entries(timeOfDay).map(([key, seconds]) => ({ key, seconds: round(seconds) })),
    content: Object.entries(content).map(([key, value]) => ({ key, seconds: round(value.seconds), videos: value.videos.size })),
    completion,
    lengths: lengths.map((bucket) => ({
      key: bucket.key,
      videos: bucket.videos,
      seconds: round(bucket.seconds),
      completion_percent: bucket.progressCount > 0 ? Math.round(bucket.progressSum / bucket.progressCount * 100) : null,
    })),
    channels,
    tags,
    subscriptions: {
      followed_channels: followedRows.length,
      watched_channels: followedRows.filter((row) => channelMap.has(row.channel_id)).length,
      published_videos: publishedTotal,
      watched_published_videos: publishedWatched,
      unwatched_channels: unwatchedChannels,
    },
    planning: {
      scheduled: planning.scheduled ?? 0,
      watched: planning.watched ?? 0,
      still_planned: planning.still_planned ?? 0,
    },
    discoveries,
    profiles,
    sponsorblock_categories: sponsorblockCategories.map((item) => ({
      category: item.category,
      seconds: round(item.seconds),
      skip_count: item.skip_count,
    })),
  };
}
