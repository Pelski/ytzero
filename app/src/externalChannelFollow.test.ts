import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

test("visiting an external video's channel never follows it without an explicit follow", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-external-follow-"));
  try {
    const child = Bun.spawn([process.execPath, "app/tests/externalChannelFollowHarness.ts"], {
      cwd: resolve(import.meta.dir, "../.."),
      env: { ...Bun.env, DB_PATH: resolve(root, "db", "test.db"), AVATAR_DIR: resolve(root, "avatars"), DOWNLOADS_DIR: resolve(root, "downloads") },
      stdout: "pipe", stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0) throw new Error(`External channel follow harness failed:\n${stdout}\n${stderr}`);
    expect(stdout).toContain("RESULT external channel follow");
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60_000);
