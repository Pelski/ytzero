import { describe, expect, test } from "bun:test";
import { AsyncDatabaseClient } from "../../databaseClient";
import { DATABASE_MIGRATIONS } from "../../databaseMigrations";
import { INVIDIOUS_COMPAT_ENV, invidiousCompatEnvironment } from "./policy";

describe("Invidious API policy", () => {
  test("the environment decides only when it says so clearly", () => {
    const env = (value?: string) => invidiousCompatEnvironment({ [INVIDIOUS_COMPAT_ENV]: value });
    for (const on of ["1", "true", "YES", " on "]) expect(env(on)).toBe(true);
    for (const off of ["0", "false", "No", "off"]) expect(env(off)).toBe(false);
    for (const unset of [undefined, "", "maybe"]) expect(env(unset)).toBeNull();
  });

  test("the migration creates the policy disabled and the token table keyed by a unique digest", async () => {
    const database = new AsyncDatabaseClient("sqlite", ":memory:");
    await database.exec("CREATE TABLE users (id INTEGER PRIMARY KEY)");
    await database.exec("PRAGMA foreign_keys = ON");
    const migration = DATABASE_MIGRATIONS.find((candidate) => candidate.name === "invidious-compat-api")!;
    for (const step of migration.sqlite) if (step.kind === "sql") await database.exec(step.statement);
    expect(await database.prepare("SELECT enabled, signing_secret FROM invidious_compat_policy").all()).toEqual([{ enabled: 0, signing_secret: "" }]);
    await database.exec("INSERT INTO users (id) VALUES (1)");
    await database.exec("INSERT INTO invidious_client_tokens (id, user_id, token_hash) VALUES ('a', 1, 'h')");
    await expect(database.exec("INSERT INTO invidious_client_tokens (id, user_id, token_hash) VALUES ('b', 1, 'h')")).rejects.toThrow();
    await database.exec("DELETE FROM users WHERE id = 1");
    expect((await database.prepare("SELECT COUNT(*) AS count FROM invidious_client_tokens").get<{ count: number }>())?.count).toBe(0);
  });
});
