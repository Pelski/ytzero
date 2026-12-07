import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-search-bulk-tags-"));
let result: Record<string, unknown> = {};

beforeAll(async () => {
  const child = Bun.spawn([process.execPath, "app/tests/searchAndBulkTagsHarness.ts"], {
    cwd: resolve(import.meta.dir, "../.."),
    env: { ...Bun.env, DB_PATH: resolve(root, "db", "source.db"), AVATAR_DIR: resolve(root, "avatars"), DOWNLOADS_DIR: resolve(root, "downloads") },
    stdout: "pipe", stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(`Search and tagging harness failed:\n${stderr}\n${stdout}`);
  const line = stdout.split("\n").find((entry) => entry.startsWith("RESULT "));
  if (!line) throw new Error(`Search and tagging harness returned no result:\n${stderr}\n${stdout}`);
  result = JSON.parse(line.slice("RESULT ".length));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("local search suggestions and bulk channel tags", () => {
  test("matches literal wildcard characters and isolates followed channels by profile", () => {
    expect(result.local).toEqual({ channels: [{ channel_id: "UC-owned-a", title: "Gamma%_Literal", thumbnail: "" }], suggestions: [] });
    expect(result.prefix).toEqual({ channels: [
      { channel_id: "UC-owned-b", title: "Gamma Other", thumbnail: "" },
      { channel_id: "UC-owned-a", title: "Gamma%_Literal", thumbnail: "" },
    ], suggestions: [] });
    expect(result.child).toEqual({ channels: [{ channel_id: "UC-foreign", title: "Gamma Secret", thumbnail: "" }], suggestions: [] });
  });
  test("never sends restricted child queries to YouTube, and sends adult queries only after opt-in", () => {
    expect(result.sentWhileDisabled).toBe(0);
    expect(result.enabled).toEqual({ channels: [
      { channel_id: "UC-owned-b", title: "Gamma Other", thumbnail: "" },
      { channel_id: "UC-owned-a", title: "Gamma%_Literal", thumbnail: "" },
    ], suggestions: ["Gamma tutorial", "Gamma guide"] });
    expect(result.sentQueries).toBe(1);
  });
  test("rejects foreign resources atomically and propagates add/remove idempotently", () => {
    expect(result.invalid).toBe(404);
    expect(result.invalidTag).toBe(404);
    expect(result.before).toBe(0);
    expect(result.added).toBe(200);
    expect(result.repeated).toBe(200);
    expect(result.afterAdd).toBe(2);
    expect(result.inherited).toBe("channel");
    expect(result.removed).toBe(200);
    expect(result.afterRemove).toBe(1);
    expect(result.inheritedAfterRemove).toBeNull();
  });
});
