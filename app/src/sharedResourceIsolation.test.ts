import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-shared-isolation-test-"));
let result: Record<string, any> = {};

beforeAll(async () => {
  const process = Bun.spawn(["bun", "app/tests/sharedResourceIsolationHarness.ts"], {
    cwd: resolve(import.meta.dir, "../.."),
    env: { ...Bun.env, DB_PATH: resolve(root, "db", "isolation.db"), AVATAR_DIR: resolve(root, "avatars"), DOWNLOADS_DIR: resolve(root, "downloads") },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(process.stdout).text(), new Response(process.stderr).text(), process.exited]);
  if (exitCode !== 0) throw new Error(`Shared resource isolation harness failed:\n${stderr}\n${stdout}`);
  const line = stdout.split("\n").find((entry) => entry.startsWith("RESULT "));
  if (!line) throw new Error(`Harness returned no result:\n${stdout}\n${stderr}`);
  result = JSON.parse(line.slice("RESULT ".length));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("shared resource isolation", () => {
  test("another profile cannot remove tag assignments it does not own", () => {
    expect(result.foreignVideoDelete).toBe(404);
    expect(result.foreignChannelDelete).toBe(404);
    expect(result.afterForeign).toEqual({ video: 1, channel: 1 });
    expect(result.ownVideoDelete).toBe(200);
    expect(result.ownChannelDelete).toBe(200);
    expect(result.afterOwn).toEqual({ video: 0, channel: 0 });
  });

  test("shared channel columns need admin or a followed channel", () => {
    expect(result.strangerStatuses).toEqual([403, 403, 403, 403]);
    expect(result.customTitleAfterStranger).toBeNull();
    expect(result.followerRename).toBe(200);
    expect(result.adminRename).toBe(200);
  });

  test("channel resolution only reaches YouTube hosts", () => {
    expect(result.loopback).toBe(400);
    expect(result.foreignHttps).toBe(400);
    expect(result.lookalike).toBe(400);
    expect(result.redirected).toBe(400);
    expect(result.redirectedHosts).toEqual(["www.youtube.com"]);
    expect(result.redirectModes).toEqual(["manual"]);
    expect(result.byId).toBe(200);
    expect(result.byIdChannel).toBe(`UC${"a".repeat(22)}`);
    expect(result.byHandle).toBe(200);
    expect(result.byHandleChannel).toBe(`UC${"b".repeat(22)}`);
    expect(result.byUrl).toBe(200);
    expect(result.followMissing).toBe(400);
  });

  test("webhook targets are http(s) only, child-blocked, unredirected and never echo the upstream body", () => {
    expect(result.badScheme).toBe(400);
    expect(result.badMixed).toBe(400);
    expect(result.childSave).toBe(403);
    expect(result.childTest).toBe(403);
    expect(result.goodSave).toBe(200);
    expect(result.failingStatus).toBe(400);
    expect(result.failingError).toContain("500");
    expect(result.failingError).not.toContain("INTERNAL-SECRET-BODY");
    expect(result.redirectStatus).toBe(400);
    expect(result.redirectError).not.toContain("INTERNAL-SECRET-BODY");
    expect(result.redirectModeUsed).toEqual(["manual", "manual"]);
    expect(result.storedBadStatus).toBe(400);
    expect(result.storedBadCalls).toBe(2);
  });

  test("a local-only child cannot trigger remote playlist fetches", () => {
    expect(result.localOnly).toEqual([403, 404, 404]);
    expect(result.localOnlyFetches).toBe(0);
  });

  test("all_sources lists only videos the profile has a relation to", () => {
    expect(result.allSourceIds).toContain("likedvid001");
    expect(result.allSourceIds).not.toContain("foreignvid1");
  });
});
