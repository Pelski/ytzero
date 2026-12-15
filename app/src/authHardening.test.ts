import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-auth-hardening-test-"));
let completed = false;

beforeAll(async () => {
  const environment = { ...Bun.env };
  // The harness asserts the default trusted-proxy list and same-host origin checks.
  delete environment.YTZERO_TRUSTED_PROXIES;
  delete environment.APP_URL;
  const process = Bun.spawn(["bun", "app/tests/authHardeningHarness.ts"], {
    cwd: resolve(import.meta.dir, "../.."),
    env: {
      ...environment,
      DB_PATH: resolve(root, "db", "auth.db"),
      AVATAR_DIR: resolve(root, "avatars"),
      DOWNLOADS_DIR: resolve(root, "downloads"),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ]);
  if (exitCode !== 0) throw new Error(`auth hardening harness failed:\n${stderr}\n${stdout}`);
  completed = true;
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("authentication and authorization hardening", () => {
  test("guards owner-only settings, stale sessions, cross-site requests, PIN guessing, proxy identity and encoded paths", () => {
    expect(completed).toBe(true);
  });
});
