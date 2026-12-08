import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_SEASONAL_THEME_ROUTE_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("seasonal theme setting suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/seasonalThemeSettingRoute.test.ts", ISOLATION_FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-seasonal-theme-route-"));
  process.env.DB_PATH = resolve(root, "db.sqlite");
  const { getUserSetting } = await import("./db");
  const { SEASONAL_THEMES } = await import("../../shared/seasonalTheme");
  const { api } = await import("./routes");
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const put = (body: unknown) => api.request("http://localhost/settings", {
    method: "PUT",
    headers: { Cookie: "ytzero_profile=1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  describe("seasonal_theme setting", () => {
    test("defaults to auto and stores every valid choice", async () => {
      const initial = await (await api.request("http://localhost/settings", { headers: { Cookie: "ytzero_profile=1" } })).json() as any;
      expect(initial.settings.seasonal_theme).toBe("auto");
      for (const theme of ["off", ...SEASONAL_THEMES, "auto"]) {
        expect((await put({ seasonal_theme: theme })).status).toBe(200);
        expect(getUserSetting(1, "seasonal_theme")).toBe(theme);
      }
    });

    test("rejects anything else and keeps the stored value", async () => {
      expect((await put({ seasonal_theme: "halloween" })).status).toBe(200);
      for (const seasonal_theme of ["on", "", "Christmas", "eastr", 1, null]) {
        expect((await put({ seasonal_theme })).status).toBe(400);
      }
      expect(getUserSetting(1, "seasonal_theme")).toBe("halloween");
    });
  });
}
