import { test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

test("feed-less playlist import keeps stored data on outage and never guesses an ambiguous owner", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-feedless-"));
  try {
    const child = Bun.spawn([process.execPath, "app/tests/feedlessPlaylistImportHarness.ts"], {
      cwd: resolve(import.meta.dir, "../.."),
      env: { ...Bun.env, DB_PATH: resolve(root, "db", "test.db"), AVATAR_DIR: resolve(root, "avatars"), DOWNLOADS_DIR: resolve(root, "downloads"), LOG_DIR: resolve(root, "logs") },
      stdout: "pipe", stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0 || !stdout.includes("RESULT feedless playlist import")) throw new Error(`Harness failed:\n${stdout}\n${stderr}`);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);
