import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-continue-watching-test-"));
let result: Record<string, any> = {};

beforeAll(async () => {
  const process = Bun.spawn(["bun", "app/tests/continueWatchingHarness.ts"], {
    cwd: resolve(import.meta.dir, "../.."),
    env: { ...Bun.env, DB_PATH: resolve(root, "db", "source.db"), AVATAR_DIR: resolve(root, "avatars") },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ]);
  if (exitCode !== 0) throw new Error(`Continue watching harness failed:\n${stderr}\n${stdout}`);
  const line = stdout.split("\n").find((entry) => entry.startsWith("RESULT "));
  if (!line) throw new Error(`Continue watching harness returned no result:\n${stdout}`);
  result = JSON.parse(line.slice("RESULT ".length));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("Continue watching shelf in the composed feed", () => {
  test("lists partially watched videos", () => {
    expect([...result.shelfBefore].sort()).toEqual(["partial0001", "partial0002", "partial0003"]);
  });

  test("drops a partially watched video once it is marked as watched", () => {
    expect(result.completeStatus).toBe(200);
    expect([...result.shelfAfter].sort()).toEqual(["partial0001", "partial0003"]);
    expect([...result.inProgressAfter].sort()).toEqual(["partial0001", "partial0003"]);
    expect(result.undoStatus).toBe(200);
  });
});
