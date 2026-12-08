import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";
import { summarizeCompletion } from "./insightMetrics";

describe("insights completion summary", () => {
  test("separates brief, in-progress and completed videos at stable thresholds", () => {
    expect(summarizeCompletion([0.04, 0.1, 0.56, 0.9, 1.4])).toEqual({
      completed: 2,
      in_progress: 2,
      brief: 1,
      total: 5,
      average_percent: 52,
    });
  });

  test("returns a zero average when no progress is known", () => {
    expect(summarizeCompletion([])).toEqual({ completed: 0, in_progress: 0, brief: 0, total: 0, average_percent: 0 });
  });
});

const ISOLATION_FLAG = "YTZERO_INSIGHTS_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("household insights suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/insights.test.ts", ISOLATION_FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-insights-"));
  process.env.DB_PATH = resolve(root, "db.sqlite");
  // The database module opens DB_PATH on import, so it must load after the path is set.

  const { db } = await import("./db");
  const { buildHouseholdInsights } = await import("./insights");
  const { addCalendarDays, zonedDayHour } = await import("./timeZone");

  const today = zonedDayHour().day;
  const daysAgo = (days: number) => addCalendarDays(today, -days);
  const recentIso = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const oldIso = new Date(Date.now() - 200 * 86_400_000).toISOString();
  const sqlTime = (iso: string) => iso.slice(0, 19).replace("T", " ");

  db.prepare("INSERT INTO users(id,name) VALUES(2,'Second')").run();
  db.prepare(`INSERT INTO channels(channel_id,title,url) VALUES
    ('UCwatched','Watched channel',''), ('UCquiet','Quiet channel',''), ('UCmarked','Marked channel',''), ('UCnew','New channel','')`).run();
  db.prepare(`INSERT INTO user_channels(user_id,channel_id,followed) VALUES
    (1,'UCwatched',1), (1,'UCquiet',1), (1,'UCmarked',1)`).run();
  db.prepare(`INSERT INTO videos(video_id,channel_id,title,is_short,live_status,duration,published_at) VALUES
    ('short-finished','UCwatched','Short finished',0,'none','5:00',?),
    ('long-partial','UCwatched','Long partial',0,'none','1:30:00',?),
    ('quiet-1','UCquiet','Quiet 1',0,'none','12:00',?),
    ('quiet-2','UCquiet','Quiet 2',0,'none','12:00',?),
    ('quiet-old','UCquiet','Quiet old',0,'none','12:00',?),
    ('marked-1','UCmarked','Marked 1',0,'none','12:00',?),
    ('marked-2','UCmarked','Marked 2',0,'none','12:00',?),
    ('new-video','UCnew','New video',0,'none','20:00',?),
    ('second-video','UCnew','Second profile video',0,'none','20:00',?)`)
    .run(recentIso, recentIso, recentIso, recentIso, oldIso, recentIso, recentIso, recentIso, recentIso);
  db.prepare(`INSERT INTO user_videos(user_id,video_id,status,watched,watch_position,watch_duration) VALUES
    (1,'short-finished','archived',1,300,300),
    (1,'long-partial','inbox',NULL,1350,5400),
    (1,'marked-1','archived',1,NULL,NULL),
    (1,'new-video','queued',NULL,600,1200)`).run();
  db.prepare(`INSERT INTO watch_time_log(user_id,video_id,day,hour,seconds) VALUES
    (1,'short-finished',?,20,300),
    (1,'long-partial',?,21,1000),
    (1,'long-partial',?,22,350),
    (1,'new-video',?,9,600),
    (2,'second-video',?,10,900)`).run(daysAgo(1), daysAgo(1), daysAgo(0), daysAgo(0), daysAgo(0));
  db.prepare(`INSERT INTO history(user_id,video_id,watched_at) VALUES
    (1,'short-finished',?), (1,'long-partial',?), (1,'marked-1',?), (1,'new-video',?), (1,'quiet-old',?)`)
    .run(sqlTime(oldIso), sqlTime(recentIso), sqlTime(recentIso), sqlTime(recentIso), sqlTime(oldIso));
  db.prepare(`INSERT INTO scheduling_event_log(user_id,video_id,channel_id,bucket,local_day) VALUES
    (1,'short-finished','UCwatched','today',?), (1,'new-video','UCnew','tonight',?)`).run(daysAgo(2), daysAgo(1));
  db.prepare(`INSERT INTO sponsorblock_skip_log(event_id,user_id,video_id,segment_uuid,category,skipped_seconds,day) VALUES
    ('skip-1',1,'long-partial','seg-1','sponsor',42.4,?)`).run(daysAgo(0));

  test("one profile: completion, lengths, subscriptions, plans and discoveries", async () => {
    const insights = await buildHouseholdInsights(30, 1);

    expect(insights.summary).toMatchObject({
      total_seconds: 2250,
      videos_started: 3,
      videos_completed: 1,
      active_days: 2,
      streak_days: 2,
      longest_streak_days: 2,
      sponsorblock_saved_seconds: 42,
      sponsorblock_skips: 1,
    });
    expect(insights.lengths).toEqual([
      { key: "short", videos: 1, seconds: 300, completion_percent: 100 },
      { key: "medium", videos: 1, seconds: 600, completion_percent: 50 },
      { key: "long", videos: 0, seconds: 0, completion_percent: null },
      { key: "marathon", videos: 1, seconds: 1350, completion_percent: 25 },
    ]);
    expect(insights.channels.map(({ channel_id, videos, completed, active_days, followed }) => ({ channel_id, videos, completed, active_days, followed }))).toEqual([
      { channel_id: "UCwatched", videos: 2, completed: 1, active_days: 2, followed: true },
      { channel_id: "UCnew", videos: 1, completed: 0, active_days: 1, followed: false },
    ]);
    // Marked-watched channels count as watched; uploads outside the range do not count.
    expect(insights.subscriptions).toMatchObject({
      followed_channels: 3,
      watched_channels: 1,
      published_videos: 6,
      watched_published_videos: 2,
    });
    expect(insights.subscriptions.unwatched_channels).toEqual([
      { channel_id: "UCquiet", title: "Quiet channel", thumbnail: "", published: 2, last_watched_day: zonedDayHour(new Date(oldIso)).day },
    ]);
    expect(insights.planning).toEqual({ scheduled: 2, watched: 1, still_planned: 1 });
    // UCwatched was first watched long ago, so only the new channel is a discovery.
    expect(insights.discoveries.map((channel) => [channel.channel_id, channel.followed])).toEqual([["UCnew", false]]);
    expect(insights.profiles).toEqual([]);
  });

  test("household scope adds every profile with viewing time", async () => {
    const insights = await buildHouseholdInsights(7, null);

    expect(insights.summary.total_seconds).toBe(3150);
    expect(insights.profiles.map((profile) => [profile.id, profile.seconds, profile.videos])).toEqual([[1, 2250, 3], [2, 900, 1]]);
  });
}
