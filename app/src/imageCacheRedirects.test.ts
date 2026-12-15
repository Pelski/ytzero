import { test, expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

test("the image proxy re-validates every redirect hop against the allowlist", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-img-redirect-"));
  try {
    const child = Bun.spawn([process.execPath, "app/tests/imageCacheRedirectHarness.ts"], {
      cwd: resolve(import.meta.dir, "../.."),
      env: { ...Bun.env, DB_PATH: resolve(root, "db", "test.db"), AVATAR_DIR: resolve(root, "avatars"), DOWNLOADS_DIR: resolve(root, "downloads"), IMG_CACHE_DIR: resolve(root, "img") },
      stdout: "pipe", stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0) throw new Error(`Image cache harness failed:\n${stdout}\n${stderr}`);
    expect(stdout).toContain("RESULT image cache redirects");
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);
