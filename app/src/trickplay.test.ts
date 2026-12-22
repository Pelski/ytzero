import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createTrickplay, trickplayInterval, trickplaySheetPath, trickplayIndexPath, VIEWER_GRACE_MS } from "./trickplay";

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

/** A 60-second clip plus an ffmpeg wrapper that logs every frame grab (and can hang to simulate a stuck file). */
async function fixture(root: string, hang = false) {
  const clip = resolve(root, "clip.mp4");
  const made = Bun.spawn(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10:duration=60", "-g", "20", "-pix_fmt", "yuv420p", clip]);
  expect(await made.exited).toBe(0);
  const calls = resolve(root, "calls.log");
  const wrapper = resolve(root, "ffmpeg.sh");
  writeFileSync(wrapper, `#!/bin/sh\ncase "$*" in *-frames:v*) echo grab >> "${calls}"; ${hang ? "exec sleep 30" : ""};; esac\nexec ffmpeg "$@"\n`);
  chmodSync(wrapper, 0o755);
  const grabs = () => existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").length : 0;
  return { clip, wrapper, grabs };
}

test.skipIf(!hasFfmpeg)("previews a viewer asked for pause when the viewer leaves and resume where they stopped", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-trickplay-pause-"));
  try {
    const { clip, wrapper, grabs } = await fixture(root);
    // Every clock read moves 8 s on: the viewer counts as gone after a few frames.
    let clock = 0;
    const leaving = createTrickplay({ ffmpeg: wrapper, now: () => (clock += 8_000) });
    expect(await leaving.ensure(clip, 10, "viewer")).toBeNull();
    const done = grabs();
    expect(done).toBeGreaterThan(0);
    expect(done).toBeLessThan(6);
    expect(existsSync(trickplayIndexPath(clip))).toBe(false);

    // A later viewer continues from the frames already made.
    const staying = createTrickplay({ ffmpeg: wrapper });
    const index = await staying.ensure(clip, 10, "viewer");
    expect(index?.count).toBe(6);
    expect(grabs()).toBe(6);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60_000);

test.skipIf(!hasFfmpeg)("a background run finishes without a viewer, and a stuck file is given up instead of pinning a core", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-trickplay-bg-"));
  try {
    const { clip, wrapper } = await fixture(root);
    let clock = 0;
    const background = createTrickplay({ ffmpeg: wrapper, now: () => (clock += VIEWER_GRACE_MS) });
    expect((await background.ensure(clip, 10))?.count).toBe(6);

    const stuckRoot = resolve(root, "stuck");
    mkdirSync(stuckRoot);
    const stuck = await fixture(stuckRoot, true);
    const hanging = createTrickplay({ ffmpeg: stuck.wrapper, frameTimeoutMs: 300 });
    const started = performance.now();
    expect(await hanging.ensure(stuck.clip, 10)).toBeNull();
    expect(performance.now() - started).toBeLessThan(10_000);
    // The failed file is not retried until it changes.
    expect(hanging.request(stuck.clip, 10)).toBe("unavailable");
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60_000);
