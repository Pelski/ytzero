import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { Hono } from "hono";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";

const FLAG = "YTZERO_LOCAL_CHANNEL_TEST_ISOLATED";
if (process.env[FLAG] !== "1") {
  test("folder-backed channels run in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/localChannels.test.ts", FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-local-channels-"));
  const folder = resolve(root, "Courses");
  mkdirSync(folder);
  process.env.DB_PATH = resolve(root, "local.db");
  process.env.RESTORE_SESSION_DIR = resolve(root, "restore-sessions");
  const { db } = await import("./db");
  const { database } = await import("./database");
  const { createLocalChannel, localVideoPath, scanLocalChannel } = await import("./localChannels");
  const { registerLocalChannelRoutes } = await import("./routes/localChannelRoutes");
  const backup = await import("./portableBackup");
  const router = new Hono<{ Variables: { userId: number } }>();
  registerLocalChannelRoutes(router, { currentUserId: () => 1, isAdmin: () => true });

  afterAll(async () => {
    db.close();
    await database.close();
    rmSync(root, { recursive: true, force: true });
  });

  describe("local channels", () => {
    test("scans direct video files, preserves IDs/progress, and marks removed files unavailable", async () => {
      writeFileSync(resolve(folder, "first_lesson.mp4"), "0123456789");
      writeFileSync(resolve(folder, "notes.txt"), "not video");
      mkdirSync(resolve(folder, "nested"));
      writeFileSync(resolve(folder, "nested", "hidden.mp4"), "not directly contained");
      symlinkSync(resolve(folder, "first_lesson.mp4"), resolve(folder, "alias.mp4"));
      const channel = await createLocalChannel(folder, undefined, 1);
      expect(channel.title).toBe("Courses");
      const initial = db.prepare("SELECT v.video_id, v.title FROM videos v WHERE v.channel_id=?").all(channel.channel_id) as Array<{ video_id: string; title: string }>;
      expect(initial).toHaveLength(1);
      expect(initial[0].title).toBe("first lesson");
      db.prepare("INSERT INTO user_videos(user_id,video_id,watch_position,watch_duration) VALUES(1,?,?,?)").run(initial[0].video_id, 4, 10);
      const media = await router.request(`/local-videos/${encodeURIComponent(initial[0].video_id)}/media`, { headers: { Range: "bytes=3-6" } });
      expect(media.status).toBe(206);
      expect(media.headers.get("content-range")).toBe("bytes 3-6/10");
      expect(await media.text()).toBe("3456");
      expect((await scanLocalChannel(channel.channel_id)).added).toBe(0);
      expect(db.prepare("SELECT watch_position FROM user_videos WHERE user_id=1 AND video_id=?").get(initial[0].video_id)).toEqual({ watch_position: 4 });
      rmSync(resolve(folder, "first_lesson.mp4"));
      expect((await scanLocalChannel(channel.channel_id)).removed).toBe(1);
      expect(await localVideoPath(initial[0].video_id)).toBeNull();
      writeFileSync(resolve(folder, "first_lesson.mp4"), "replacement");
      expect((await scanLocalChannel(channel.channel_id)).added).toBe(0);
      expect(db.prepare("SELECT is_unavailable FROM videos WHERE video_id=?").get(initial[0].video_id)).toEqual({ is_unavailable: 0 });
    });

    test("rejects traversal and non-admin folder management", async () => {
      const channel = db.prepare("SELECT channel_id FROM local_channels LIMIT 1").get() as { channel_id: string };
      const video = db.prepare("SELECT video_id FROM local_videos LIMIT 1").get() as { video_id: string };
      db.prepare("UPDATE local_videos SET file_name='../outside.mp4' WHERE video_id=?").run(video.video_id);
      expect(await localVideoPath(video.video_id)).toBeNull();
      db.prepare("UPDATE local_videos SET file_name='first_lesson.mp4' WHERE video_id=?").run(video.video_id);
      const denied = new Hono<{ Variables: { userId: number } }>();
      registerLocalChannelRoutes(denied, { currentUserId: () => 1, isAdmin: () => false });
      expect((await denied.request("/local-channels", { method: "POST", body: JSON.stringify({ folder }) })).status).toBe(403);
      expect((await denied.request(`/local-channels/${encodeURIComponent(channel.channel_id)}/scan`, { method: "POST" })).status).toBe(403);
      db.prepare("DELETE FROM user_channels WHERE user_id=1 AND channel_id=?").run(channel.channel_id);
      expect((await router.request(`/local-videos/${encodeURIComponent(video.video_id)}/media`)).status).toBe(404);
      db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(?,?,1)").run(1, channel.channel_id);
    });

    test("portable backup excludes local paths, videos, subscriptions and progress; replace retains machine-bound state", async () => {
      const channel = db.prepare("SELECT channel_id,folder_path FROM local_channels LIMIT 1").get() as { channel_id: string; folder_path: string };
      const video = db.prepare("SELECT video_id FROM local_videos LIMIT 1").get() as { video_id: string };
      const profile = db.prepare("SELECT portable_uuid FROM users WHERE id=1").get() as { portable_uuid: string };
      const sections = ["instance.channels", "profile.subscriptions", "profile.video-state", "profile.history", "library.referenced-videos"];
      const zip = await backup.createPortableBackup({ profiles: [profile.portable_uuid], sections });
      const entries = backup.readPortableZip(zip);
      for (const [path, bytes] of entries) {
        if (path === "manifest.json") continue;
        const content = new TextDecoder().decode(bytes);
        expect(content).not.toContain(channel.channel_id);
        expect(content).not.toContain(channel.folder_path);
        expect(content).not.toContain(video.video_id);
      }
      const analysis = await backup.analyzePortableBackup(1, zip);
      const plan = await backup.planPortableRestore(1, analysis.sessionId, {
        mappings: { [profile.portable_uuid]: { action: "merge", targetProfileId: 1 } }, sections, strategy: "replace",
      });
      await backup.commitPortableRestore(1, analysis.sessionId, plan.planRevision);
      expect(db.prepare("SELECT followed FROM user_channels WHERE user_id=1 AND channel_id=?").get(channel.channel_id)).toEqual({ followed: 1 });
      expect(db.prepare("SELECT watch_position FROM user_videos WHERE user_id=1 AND video_id=?").get(video.video_id)).toEqual({ watch_position: 4 });
    });
  });
}
