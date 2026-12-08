import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-live-chat-routes-test-"));
let result: Record<string, any> = {};

beforeAll(async () => {
  const process = Bun.spawn(["bun", "app/tests/liveChatRoutesHarness.ts"], {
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
  if (exitCode !== 0) throw new Error(`Live chat route harness failed:\n${stderr}\n${stdout}`);
  const line = stdout.split("\n").find((entry) => entry.startsWith("RESULT "));
  if (!line) throw new Error(`Live chat route harness returned no result:\n${stdout}`);
  result = JSON.parse(line.slice("RESULT ".length));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("live chat route", () => {
  test("is off until the plugin is enabled and never reaches YouTube while off", () => {
    expect(result.disabled.status).toBe(403);
    expect(result.callsAfterDisabled).toBe(0);
  });

  test("rejects malformed ids and child profiles before any request to YouTube", () => {
    expect(result.invalid.status).toBe(400);
    expect(result.asChild.status).toBe(403);
    expect(result.callsAfterChild).toBe(0);
  });

  test("forwards the continuation token, drops an oversized one, and is never cached", () => {
    expect(result.first.status).toBe(200);
    expect(result.first.cache).toBe("no-store");
    expect(result.followUp.body.continuation).toBe("next");
    expect(result.calls[1].continuation).toBe("opaque-token");
    expect(result.calls[2].continuation).toBeUndefined();
  });

  test("tells a rate-limited client to back off and hides other failures behind a bad gateway", () => {
    expect(result.rateLimited.status).toBe(429);
    expect(result.broken.status).toBe(502);
  });
});
