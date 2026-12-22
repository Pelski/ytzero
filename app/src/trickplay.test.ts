import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { trickplayInterval, trickplaySheetPath, trickplayIndexPath } from "./trickplay";

test("interval is ~10s, grows to cap the frame count and names stay beside the video", () => {
  expect(trickplayInterval(25)).toBe(10);
  expect(trickplayInterval(3000)).toBe(10);
  expect(trickplayInterval(7200)).toBe(24);
  expect(trickplayInterval(600, 30)).toBe(30);
  expect(trickplayInterval(36000, 60)).toBe(120);
  expect(trickplaySheetPath("/d/A [x].mp4", 2)).toBe("/d/A [x].trickplay-002.jpg");
  expect(trickplayIndexPath("/d/A [x].webm")).toBe("/d/A [x].trickplay.json");
});

const hasFfmpeg = Bun.which("ffmpeg") !== null && Bun.which("ffprobe") !== null;
test.skipIf(!hasFfmpeg)("trickplay routes generate, serve and guard sprite sheets", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-trickplay-"));
  try {
    const child = Bun.spawn([process.execPath, "app/tests/trickplayRoutesHarness.ts"], {
      cwd: resolve(import.meta.dir, "../.."),
      env: { ...Bun.env, DB_PATH: resolve(root, "db", "test.db"), AVATAR_DIR: resolve(root, "avatars"), DOWNLOADS_DIR: resolve(root, "downloads") },
      stdout: "pipe", stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0) throw new Error(`Trickplay harness failed:\n${stdout}\n${stderr}`);
    expect(stdout).toContain("RESULT trickplay routes");
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60_000);
