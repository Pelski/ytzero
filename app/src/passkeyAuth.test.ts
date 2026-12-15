import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-passkey-auth-test-"));
let completed = false;

beforeAll(async () => {
  const process = Bun.spawn(["bun", "app/tests/passkeyAuthHarness.ts"], {
    cwd: resolve(import.meta.dir, "../.."),
    env: {
      ...Bun.env,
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
  if (exitCode !== 0) throw new Error(`passkey auth harness failed:\n${stderr}\n${stdout}`);
  completed = true;
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("passkey ceremonies", () => {
  test("bind challenges to their ceremony and principal, and sign in only with credentials the active method allows", () => {
    expect(completed).toBe(true);
  });
});
