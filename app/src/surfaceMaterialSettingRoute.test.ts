import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_SURFACE_MATERIAL_ROUTE_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("surface material setting suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/surfaceMaterialSettingRoute.test.ts", ISOLATION_FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-surface-material-route-"));
  process.env.DB_PATH = resolve(root, "db.sqlite");
  const { getUserSetting } = await import("./db");
  const { SURFACE_MATERIALS } = await import("../../shared/surfaceMaterial");
  const { api } = await import("./routes");
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const put = (body: unknown) => api.request("http://localhost/settings", {
    method: "PUT",
    headers: { Cookie: "ytzero_profile=1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  describe("surface_material setting", () => {
    test("defaults to default and stores every valid material", async () => {
      const initial = await (await api.request("http://localhost/settings", { headers: { Cookie: "ytzero_profile=1" } })).json() as any;
      expect(initial.settings.surface_material).toBe("default");
      for (const material of [...SURFACE_MATERIALS, "default"]) {
        expect((await put({ surface_material: material })).status).toBe(200);
        expect(getUserSetting(1, "surface_material")).toBe(material);
      }
    });

    test("rejects anything else and keeps the stored value", async () => {
      expect((await put({ surface_material: "onyx" })).status).toBe(200);
      for (const surface_material of ["", "Onyx", "glass", "clear", "onyx ", 'x"]{}', 1, null]) {
        expect((await put({ surface_material })).status).toBe(400);
      }
      expect(getUserSetting(1, "surface_material")).toBe("onyx");
    });
  });
}
