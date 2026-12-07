import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";
import type { VideoInfo } from "./youtube";

const ISOLATION_FLAG = "YTZERO_DIRECT_SHORT_CLASSIFICATION_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("direct short classification runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/videoInfoPersistence.test.ts", ISOLATION_FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-direct-short-classification-"));
  process.env.DB_PATH = resolve(root, "db.sqlite");

  // DB_PATH must be set before either database module is evaluated.
  const { db } = await import("./db");
  const { persistDirectVideoInfo } = await import("./videoInfoPersistence");
  db.prepare("INSERT INTO channels(channel_id,title,url) VALUES('UCdirect','Direct channel','')").run();

  const info: VideoInfo = {
    videoId: "long-direct", title: "Ordinary upload", uploaderTitle: "Ordinary upload",
    channelId: "UCdirect", channelTitle: "Direct channel", description: "", thumbnail: "",
    viewCount: null, publishedAt: "2026-08-01", duration: "3:33", liveStatus: "none", embeddable: null,
  };

  afterAll(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  test("classifies a long direct video without a Shorts network request", async () => {
    await persistDirectVideoInfo(info);
    expect(db.prepare("SELECT is_short FROM videos WHERE video_id = 'long-direct'").get())
      .toEqual({ is_short: 0 });
  });

  test("does not replace a known Shorts verdict with an unknown one", async () => {
    await persistDirectVideoInfo({ ...info, videoId: "short-direct", duration: "0:43" });
    db.prepare("UPDATE videos SET is_short = 1 WHERE video_id = 'short-direct'").run();
    await persistDirectVideoInfo({ ...info, videoId: "short-direct", duration: "0:43" });
    expect(db.prepare("SELECT is_short FROM videos WHERE video_id = 'short-direct'").get())
      .toEqual({ is_short: 1 });
  });
}
