import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = mkdtempSync(resolve(tmpdir(), "ytzero-watch-visit-test-"));
let result: Record<string, any> = {};

beforeAll(async () => {
  const process = Bun.spawn(["bun", "app/tests/watchVisitHarness.ts"], {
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
  if (exitCode !== 0) throw new Error(`Watch visit harness failed:\n${stderr}\n${stdout}`);
  const line = stdout.split("\n").find((entry) => entry.startsWith("RESULT "));
  if (!line) throw new Error(`Watch visit harness returned no result:\n${stdout}`);
  result = JSON.parse(line.slice("RESULT ".length));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("recording that a profile opened a video", () => {
  test("records a visit to a library video", () => {
    expect(result.existing).toEqual({ status: 200, body: { ok: true, recorded: true } });
    expect(result.existingHistory).toBe(1);
  });

  test("imports a search or live result on demand instead of silently dropping the visit", () => {
    expect(result.imported).toEqual({ status: 200, body: { ok: true, recorded: true } });
    expect(result.importedRow).toBe(1);
    // One history row per visit: the first request and the repeat.
    expect(result.importedHistory).toBe(2);
    expect(result.importedAgain.body.recorded).toBe(true);
    // The second visit finds the row and does not extract metadata again.
    expect(result.importCalls).toBe(1);
  });

  test("never imports for a profile limited to the local library", () => {
    expect(result.childRestricted.status).toBe(403);
    expect(result.childRows).toBe(0);
    expect(result.childHistory).toBe(0);
  });

  test("rejects an id that cannot be imported", () => {
    expect(result.invalid.status).toBe(400);
  });
});
