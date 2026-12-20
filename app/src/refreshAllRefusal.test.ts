import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-refresh-all-refusal-"));
let result: Record<string, any> = {};

beforeAll(async () => {
  const process = Bun.spawn(["bun", "app/tests/refreshAllRefusalHarness.ts"], {
    cwd: resolve(import.meta.dir, "../.."),
    env: { ...Bun.env, DB_PATH: resolve(root, "db", "source.db") },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ]);
  if (exitCode !== 0) throw new Error(`refreshAll refusal harness failed:\n${stderr}\n${stdout}`);
  const line = stdout.split("\n").find((entry) => entry.startsWith("RESULT "));
  if (!line) throw new Error(`refreshAll refusal harness returned no result:\n${stdout}`);
  result = JSON.parse(line.slice("RESULT ".length));
}, 60_000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("scheduled feed refresh during YouTube refusals", () => {
  test("keeps fetching RSS while page requests are paused and charges no channel", () => {
    expect(result.paused.errors).toEqual([]);
    expect(result.pausedState).toEqual([
      expect.objectContaining({ channelId: "UCpaused_one", failures: 0, stored: true }),
      expect.objectContaining({ channelId: "UCpaused_two", failures: 0, stored: true }),
    ]);
    expect(result.pausedState.every((channel: any) => channel.attempted)).toBe(true);
    expect(result.pausedRequests.rss).toBe(2);
  });

  test("halts on a rate-limited feed without failure counts or consumed schedule slots", () => {
    expect(result.halted.errors).toHaveLength(1);
    for (const channel of result.haltedState) {
      expect(channel).toMatchObject({ failures: 0, attempted: null, stored: false });
    }
  });
});
