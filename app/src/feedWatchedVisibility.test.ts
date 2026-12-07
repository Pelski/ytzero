import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_FEED_WATCHED_VISIBILITY_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("watched feed visibility suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/feedWatchedVisibility.test.ts", ISOLATION_FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-feed-watched-visibility-"));
  process.env.DB_PATH = resolve(root, "db.sqlite");

  const { db, setUserSetting } = await import("./db");
  const { feedVisibilityWhere } = await import("./feedQuery");
  const { api } = await import("./routes");
  const { resolveAdjacentPlaybackVideoId } = await import("./playbackAdjacent");

  db.prepare("INSERT INTO channels(channel_id,title,url) VALUES('UCfeed','Feed channel','')").run();
  db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(1,'UCfeed',1)").run();
  db.prepare(`INSERT INTO videos(video_id,channel_id,title,is_short,published_at,is_unavailable) VALUES
    ('inbox-unwatched','UCfeed','Inbox unwatched',0,'2099-01-01',0),
    ('inbox-watched','UCfeed','Inbox watched',0,'2099-01-02',0),
    ('archived-unwatched','UCfeed','Archived unwatched',0,'2099-01-03',0),
    ('archived-watched','UCfeed','Archived watched',0,'2099-01-04',0),
    ('inbox-later','UCfeed','Inbox later',0,'2099-01-05',0),
    ('inbox-partial','UCfeed','Inbox partial',0,'2099-01-05T12:00:00Z',0),
    ('short-unwatched','UCfeed','Short unwatched',1,'2099-01-06',0),
    ('short-watched','UCfeed','Short watched',1,'2099-01-07',0),
    ('private-queued','UCfeed','Private scheduled',0,'2099-01-08',0),
    ('private-inbox','UCfeed','Private upload',0,'2099-01-09',0)`).run();
  db.prepare(`INSERT INTO user_videos(user_id,video_id,status,watched) VALUES
    (1,'inbox-watched','inbox',1),
    (1,'archived-unwatched','archived',NULL),
    (1,'archived-watched','archived',1),
    (1,'short-watched','inbox',1),
    (1,'private-queued','queued',NULL)`).run();
  db.prepare("UPDATE videos SET is_private = 1 WHERE video_id IN ('private-queued', 'private-inbox')").run();
  db.prepare("INSERT INTO user_videos(user_id,video_id,status,watch_position,watch_duration) VALUES (1,'inbox-partial','inbox',120,600)").run();

  const keepWatched = (keep: boolean) => setUserSetting(1, "keep_watched_in_feed", keep ? "1" : "0");

  function visibleIds(): string[] {
    const { where, params } = feedVisibilityWhere({}, 1);
    return db.prepare(`SELECT v.video_id FROM videos v
      LEFT JOIN user_videos uv ON uv.video_id=v.video_id AND uv.user_id=1
      WHERE ${where.join(" AND ")} ORDER BY v.video_id`).all(...params)
      .map((row: any) => row.video_id);
  }

  const request = (path: string) => api.request(`http://localhost${path}`, {
    headers: { Cookie: "ytzero_profile=1" },
  });

  async function shortsFeedIds(): Promise<string[]> {
    const response = await request("/feed?only_shorts=1&limit=50");
    const body = await response.json() as { videos: Array<{ video_id: string }> };
    return body.videos.map((video) => video.video_id).sort();
  }

  async function adjacentId(videoId: string): Promise<string | null> {
    const response = await request(`/feed/adjacent?video_id=${videoId}&direction=oldest`);
    const body = await response.json() as { video: { video_id: string } | null };
    return body.video?.video_id ?? null;
  }

  afterAll(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  describe("watched videos in the main feed", () => {
    test("marking a partial video watched removes it from Continue watching with either feed preference", async () => {
      db.prepare("INSERT INTO history(user_id,video_id,watched_at) VALUES(1,'inbox-partial','2098-01-01'),(1,'inbox-unwatched','2099-01-01')").run();
      db.prepare("INSERT INTO user_videos(user_id,video_id,status,watch_position,watch_duration) VALUES(1,'inbox-unwatched','inbox',100,600)").run();
      try {
        for (const keep of [false, true]) {
          await keepWatched(keep);
          db.prepare("UPDATE user_videos SET watched=NULL WHERE user_id=1 AND video_id='inbox-partial'").run();
          const ids = async () => {
            const response = await request("/in-progress");
            expect(response.status).toBe(200);
            return ((await response.json()) as { videos: Array<{ video_id: string }> }).videos.map((video) => video.video_id);
          };
          expect(await ids()).toContain("inbox-partial");
          const next = () => resolveAdjacentPlaybackVideoId(1, "inbox-unwatched", { version: 1, kind: "in-progress" }, "newest");
          expect(await next()).toBe("inbox-partial");
          const completed = await api.request("http://localhost/videos/inbox-partial/complete", {
            method: "POST", headers: { Cookie: "ytzero_profile=1" },
          });
          expect(completed.status).toBe(200);
          expect(await ids()).not.toContain("inbox-partial");
          expect(await next()).toBeNull();
          expect(visibleIds().includes("inbox-partial")).toBe(keep);
        }
      } finally {
        db.prepare("UPDATE user_videos SET watched=NULL WHERE user_id=1 AND video_id='inbox-partial'").run();
        db.prepare("DELETE FROM history WHERE user_id=1 AND video_id='inbox-partial'").run();
        db.prepare("DELETE FROM history WHERE user_id=1 AND video_id='inbox-unwatched'").run();
        db.prepare("DELETE FROM user_videos WHERE user_id=1 AND video_id='inbox-unwatched'").run();
      }
    });

    test("a started scheduled video joins Continue watching only when the profile places it there", async () => {
      db.prepare("INSERT INTO videos(video_id,channel_id,title,is_short,published_at,is_unavailable) VALUES('queued-partial','UCfeed','Queued partial',0,'2099-01-10',0)").run();
      db.prepare("INSERT INTO user_videos(user_id,video_id,status,watch_position,watch_duration) VALUES(1,'queued-partial','queued',120,600)").run();
      db.prepare("INSERT INTO history(user_id,video_id,watched_at) VALUES(1,'queued-partial','2097-01-01')").run();
      const ids = async () => ((await (await request("/in-progress")).json()) as { videos: Array<{ video_id: string }> }).videos.map((video) => video.video_id);
      // Queue order is most recently watched first, so the older queued video follows inbox-partial.
      const queue = () => resolveAdjacentPlaybackVideoId(1, "inbox-partial", { version: 1, kind: "in-progress" }, "newest");
      db.prepare("INSERT INTO history(user_id,video_id,watched_at) VALUES(1,'inbox-partial','2098-01-01')").run();
      try {
        for (const [placement, listed] of [["scheduled", false], ["continue", true], ["both", true], ["unknown", false]] as const) {
          setUserSetting(1, "scheduled_progress_placement", placement);
          expect((await ids()).includes("queued-partial")).toBe(listed);
          expect(await queue()).toBe(listed ? "queued-partial" : null);
        }
      } finally {
        setUserSetting(1, "scheduled_progress_placement", "scheduled");
        db.prepare("DELETE FROM history WHERE user_id=1 AND video_id IN ('queued-partial','inbox-partial')").run();
        db.prepare("DELETE FROM user_videos WHERE user_id=1 AND video_id='queued-partial'").run();
        db.prepare("DELETE FROM videos WHERE video_id='queued-partial'").run();
      }
    });

    test("hides watched videos by default", async () => {
      await keepWatched(false);
      expect(visibleIds()).toEqual(["inbox-later", "inbox-partial", "inbox-unwatched"]);
    });

    test("keeps watched inbox videos when the profile opts in", async () => {
      await keepWatched(true);
      expect(visibleIds()).toEqual(["inbox-later", "inbox-partial", "inbox-unwatched", "inbox-watched"]);
    });

    test("does not restore rejected videos to the main feed", async () => {
      await keepWatched(true);
      expect(visibleIds()).not.toContain("archived-unwatched");
      expect(visibleIds()).not.toContain("archived-watched");
    });
  });

  test("private videos never enter feed or scheduled playback lists", async () => {
    await keepWatched(true);
    expect(visibleIds()).not.toContain("private-inbox");
    const feed = await (await request("/feed?limit=50")).json() as { videos: Array<{ video_id: string }> };
    expect(feed.videos.map((video) => video.video_id)).not.toContain("private-inbox");
    const scheduled = await (await request("/watchlist")).json() as { videos: Array<{ video_id: string }> };
    expect(scheduled.videos.map((video) => video.video_id)).not.toContain("private-queued");
  });

  test("a completed scheduled video disappears from Watch later and its playback queue", async () => {
    db.prepare(`INSERT INTO user_videos(user_id,video_id,status,bucket,queued_at) VALUES
      (1,'inbox-unwatched','queued','today','2099-01-01'),
      (1,'inbox-later','queued','today','2098-01-01')`).run();
    try {
      const ids = async () => ((await (await request("/watchlist")).json()) as { videos: Array<{ video_id: string }> }).videos.map((video) => video.video_id);
      expect(await ids()).toContain("inbox-later");
      const next = () => resolveAdjacentPlaybackVideoId(1, "inbox-unwatched", { version: 1, kind: "watchlist", sort: "schedule", dueOnly: false }, "newest");
      expect(await next()).toBe("inbox-later");
      const response = await api.request("http://localhost/videos/inbox-later/complete", { method: "POST", headers: { Cookie: "ytzero_profile=1" } });
      expect(response.status).toBe(200);
      expect(await ids()).not.toContain("inbox-later");
      expect(await next()).toBeNull();
    } finally {
      db.prepare("DELETE FROM user_videos WHERE user_id=1 AND video_id IN ('inbox-unwatched','inbox-later')").run();
      db.prepare("DELETE FROM history WHERE user_id=1 AND video_id='inbox-later'").run();
    }
  });

  describe("watched shorts in the Shorts feed", () => {
    test("drops finished shorts by default", async () => {
      await keepWatched(false);
      expect(await shortsFeedIds()).toEqual(["short-unwatched"]);
    });

    test("keeps finished shorts under the same profile setting as the main feed", async () => {
      await keepWatched(true);
      expect(await shortsFeedIds()).toEqual(["short-unwatched", "short-watched"]);
    });
  });

  describe("autoplay order", () => {
    test("plays the next unwatched video even while the feed shows watched ones", async () => {
      await keepWatched(true);
      expect(visibleIds()).toContain("inbox-watched");
      expect(await adjacentId("inbox-unwatched")).toBe("inbox-later");
    });

    test("skips watched videos with the setting off as well", async () => {
      await keepWatched(false);
      expect(await adjacentId("inbox-unwatched")).toBe("inbox-later");
    });

    test("keeps partials in feed continuation only when they remain in the chronological grid", async () => {
      await keepWatched(true);
      expect(await adjacentId("inbox-later")).toBe("inbox-partial");
      await keepWatched(false);
      expect(await adjacentId("inbox-later")).toBeNull();
    });
  });
}
