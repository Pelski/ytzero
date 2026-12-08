import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_UI_FONT_ROUTE_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("interface font setting suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/uiFontSettingRoute.test.ts", ISOLATION_FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-ui-font-route-"));
  process.env.DB_PATH = resolve(root, "db.sqlite");
  const { getUserSetting } = await import("./db");
  const { api } = await import("./routes");
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const put = (body: unknown) => api.request("http://localhost/settings", {
    method: "PUT",
    headers: { Cookie: "ytzero_profile=1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  describe("ui_font setting", () => {
    test("defaults to empty and stores trimmed real family names", async () => {
      const initial = await (await api.request("http://localhost/settings", { headers: { Cookie: "ytzero_profile=1" } })).json() as any;
      expect(initial.settings.ui_font).toBe("");
      expect((await put({ ui_font: "  游ゴシック " })).status).toBe(200);
      expect(getUserSetting(1, "ui_font")).toBe("游ゴシック");
      expect((await put({ ui_font: "" })).status).toBe(200);
      expect(getUserSetting(1, "ui_font")).toBe("");
    });

    test("rejects values that could inject CSS and keeps the stored value", async () => {
      expect((await put({ ui_font: "Inter" })).status).toBe(200);
      for (const ui_font of ['Inter"; x:y', "a;b", "a{}", "url(x)", "a\\b", "a:b", "a".repeat(101), 5, null]) {
        expect((await put({ ui_font })).status).toBe(400);
      }
      expect(getUserSetting(1, "ui_font")).toBe("Inter");
    });
  });
}
