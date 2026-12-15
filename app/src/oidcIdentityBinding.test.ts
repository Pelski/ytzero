import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-oidc-binding-test-"));
let completed = false;

beforeAll(async () => {
  const process = Bun.spawn(["bun", "app/tests/oidcIdentityBindingHarness.ts"], {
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
  if (exitCode !== 0) throw new Error(`OIDC identity binding harness failed:\n${stderr}\n${stdout}`);
  completed = true;
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("OIDC mapped identities", () => {
  test("require a verified email, bind profiles to issuer and subject, and release bindings only when the mapping or issuer changes", () => {
    expect(completed).toBe(true);
  });
});
