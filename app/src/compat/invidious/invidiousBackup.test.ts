import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../../../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_INVIDIOUS_BACKUP_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("Invidious token storage and backup suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/compat/invidious/invidiousBackup.test.ts", ISOLATION_FLAG);
  }, 60_000);
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-invidious-backup-"));
  process.env.DB_PATH = resolve(root, "db", "source.db");
  process.env.RESTORE_SESSION_DIR = resolve(root, "sessions");
  process.env.AVATAR_DIR = resolve(root, "avatars");
  process.env.LOG_PATH = resolve(root, "logs", "ytzero.log");
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const backup = await import("../../portableBackup");
  const { db } = await import("../../db");
  const { compatSigningSecret, setInvidiousCompatEnabled } = await import("./policy");
  const { createClientToken, hashClientToken, listClientTokens, MAX_TOKENS_PER_PROFILE } = await import("./tokens");
  const decoder = new TextDecoder();

  describe("client token storage", () => {
    test("only a digest is stored, and listing never returns the token or its digest", async () => {
      const created = await createClientToken(1, "  Living   room  ");
      expect(created.token).toMatch(/^ytz_[0-9a-f]{64}$/);
      expect(created.label).toBe("Living room");
      const rows = db.prepare("SELECT * FROM invidious_client_tokens WHERE user_id = 1").all() as Record<string, unknown>[];
      expect(JSON.stringify(rows)).not.toContain(created.token);
      expect(rows[0].token_hash).toBe(hashClientToken(created.token));
      const listed = JSON.stringify(await listClientTokens(1));
      expect(listed).not.toContain(created.token);
      expect(listed).not.toContain(hashClientToken(created.token));
    });

    test("a profile holds a bounded number of tokens", async () => {
      const userId = Number(db.prepare("INSERT INTO users (name) VALUES ('Capped')").run().lastInsertRowid);
      for (let index = 0; index < MAX_TOKENS_PER_PROFILE; index += 1) await createClientToken(userId, `t${index}`);
      await expect(createClientToken(userId, "one too many")).rejects.toThrow("token limit reached");
    });
  });

  describe("portable backup", () => {
    test("excludes client tokens, their digests, the signing key and the enabled switch", async () => {
      await setInvidiousCompatEnabled(true);
      const secret = await compatSigningSecret();
      const created = await createClientToken(1, "BACKUP_LABEL_SENTINEL");
      const zip = await backup.createPortableBackup({ preset: "full" });
      const archive = [...backup.readPortableZip(zip).values()].map((bytes) => decoder.decode(bytes)).join("\n");
      for (const leaked of [created.token, hashClientToken(created.token), secret, "BACKUP_LABEL_SENTINEL", "invidious"]) {
        expect(archive.toLowerCase()).not.toContain(leaked.toLowerCase());
      }
    });
  });
}
