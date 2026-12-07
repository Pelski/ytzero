import { test, expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

test("playlist queue save, removal, stale reorder, and protected external deletion", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-user-playlist-"));
  try {
    const child = Bun.spawn([process.execPath, "app/tests/userPlaylistHarness.ts"], {
      cwd: resolve(import.meta.dir, "../.."),
      env: { ...Bun.env, DB_PATH: resolve(root, "db", "test.db"), AVATAR_DIR: resolve(root, "avatars"), DOWNLOADS_DIR: resolve(root, "downloads") },
      stdout: "pipe", stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0) throw new Error(`User playlist harness failed:\n${stdout}\n${stderr}`);
    if (!stdout.includes("RESULT user playlist transactions, reorder and external protection")) {
      throw new Error(`User playlist harness returned no result:\n${stderr}\n${stdout}`);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);
