import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_LOGIN_THROTTLE_ROUTES_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("login throttle route suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/loginThrottleRoutes.test.ts", ISOLATION_FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-login-throttle-"));
  process.env.DB_PATH = resolve(root, "db.sqlite");
  process.env.DOWNLOADS_DIR = resolve(root, "downloads");

  const { api } = await import("./routes");
  const { setSetting } = await import("./db");
  await setSetting("auth_method", "shared");
  await setSetting("auth_shared_username", "home");
  await setSetting("auth_shared_password_hash", await Bun.password.hash("right-password"));

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const login = (peer: string, password: string, extra: Record<string, string> = {}) => api.request(
    "http://localhost/auth/password/login",
    { method: "POST", headers: { "Content-Type": "application/json", ...extra }, body: JSON.stringify({ username: "home", password }) },
    { requestIP: () => ({ address: peer }) },
  );

  describe("login throttle on the password route", () => {
    test("parallel guesses cannot exceed the limit, and a spoofed header does not reset it", async () => {
      const statuses = (await Promise.all(Array.from({ length: 12 }, () => login("203.0.113.1", "wrong")))).map((r) => r.status);
      expect(statuses.filter((s) => s === 401)).toHaveLength(5);
      expect(statuses.filter((s) => s === 429)).toHaveLength(7);
      expect((await login("203.0.113.1", "wrong", { "x-forwarded-for": "9.9.9.9", "cf-connecting-ip": "8.8.8.8" })).status).toBe(429);
      expect((await login("203.0.113.1", "right-password")).status).toBe(429);
    });

    test("another client is not locked out, and a correct password refunds its attempt", async () => {
      expect((await login("203.0.113.2", "right-password")).status).toBe(200);
      for (let i = 0; i < 4; i++) expect((await login("203.0.113.3", "wrong")).status).toBe(401);
      expect((await login("203.0.113.3", "right-password")).status).toBe(200);
      expect((await login("203.0.113.3", "wrong")).status).toBe(401);
    });

    test("behind a trusted proxy each forwarded client has its own counter", async () => {
      for (let i = 0; i < 5; i++) expect((await login("127.0.0.1", "wrong", { "x-forwarded-for": "198.51.100.1" })).status).toBe(401);
      expect((await login("127.0.0.1", "wrong", { "x-forwarded-for": "198.51.100.1" })).status).toBe(429);
      expect((await login("127.0.0.1", "right-password", { "x-forwarded-for": "198.51.100.2" })).status).toBe(200);
    });
  });
}
