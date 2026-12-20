import { describe, expect, test } from "bun:test";
import { database } from "./database";
import { setUserSetting } from "./db";
import { ownerVideoTitleSql, videoTitleSql } from "./videoTitleSql";
import { videoSelect } from "./videoSelect";

describe("videoTitleSql", () => {
  test("translated keeps the stored title", () => {
    setUserSetting(1, "video_title", "translated");
    expect(videoTitleSql(1)).toBe("v.title");
  });

  test("original prefers uploader_title and falls back when it is empty", async () => {
    await setUserSetting(1, "video_title", "original");
    const expr = videoTitleSql(1);
    const row = await database.prepare(`SELECT ${expr} AS t FROM (SELECT 'Übersetzt' AS title, 'Original' AS uploader_title) v`).get() as { t: string };
    expect(row.t).toBe("Original");
    for (const empty of ["NULL", "''"]) {
      const fallback = await database.prepare(`SELECT ${expr} AS t FROM (SELECT 'Translated' AS title, ${empty} AS uploader_title) v`).get() as { t: string };
      expect(fallback.t).toBe("Translated");
    }
    expect(videoSelect(1)).toContain("COALESCE(NULLIF(v.uploader_title, ''), v.title) AS title");
  });

  test("shared places follow the owner profile", async () => {
    await setUserSetting(1, "video_title", "original");
    expect(ownerVideoTitleSql()).toBe("COALESCE(NULLIF(v.uploader_title, ''), v.title)");
    await setUserSetting(1, "video_title", "translated");
    expect(ownerVideoTitleSql("x")).toBe("x.title");
  });
});
