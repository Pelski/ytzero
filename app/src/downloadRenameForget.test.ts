import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_DOWNLOAD_RENAME_FORGET_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("download rename/forget suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/downloadRenameForget.test.ts", ISOLATION_FLAG);
  });
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-rename-forget-"));
  process.env.DB_PATH = resolve(root, "db.sqlite");
  process.env.DOWNLOADS_DIR = resolve(root, "downloads");
  const downloads = process.env.DOWNLOADS_DIR;

  // Dynamic imports: the modules read DB_PATH/DOWNLOADS_DIR at load time.
  const { db } = await import("./db");
  const { enqueueDownload, forgetRemovedDownloads, listRemovedDownloads, previewDownloadRename, renameDownloadsToTemplate } = await import("./downloader");

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  db.prepare("INSERT OR IGNORE INTO channels(channel_id,title,url) VALUES('UCrn','Chan','')").run();
  db.prepare("INSERT OR IGNORE INTO users(id,name) VALUES(2,'Two')").run();
  const video = (id: string, title: string) => db.prepare("INSERT INTO videos(video_id,channel_id,title,live_status,is_short,published_at) VALUES(?, 'UCrn', ?, 'none', 0, '2026-01-02T00:00:00Z')").run(id, title);
  const done = (id: string, base: string, sidecars: string[] = []) => {
    mkdirSync(join(downloads, base, ".."), { recursive: true });
    const path = join(downloads, `${base}.mp4`);
    writeFileSync(path, "media");
    for (const ext of sidecars) writeFileSync(join(downloads, `${base}${ext}`), ext);
    db.prepare("INSERT INTO downloads(video_id,status,path,size_bytes,output_base,finished_at) VALUES(?, 'done', ?, 5, ?, datetime('now'))").run(id, path, base);
    db.prepare("INSERT INTO download_owners(user_id,video_id,source) VALUES(1, ?, 'manual')").run(id);
    return path;
  };
  const row = (id: string) => db.prepare("SELECT status, path, output_base FROM downloads WHERE video_id=?").get(id) as { status: string; path: string; output_base: string } | null;

  describe("rename downloads to a new template", () => {
    test("moves the video and sidecars, rewrites the manifest and prunes the old folder", async () => {
      video("rnMove00001", "First");
      const oldPath = done("rnMove00001", "old/rnMove00001", [".en.vtt", ".nfo"]);
      expect((await previewDownloadRename("{channel}/{title}")).changes).toBe(1);

      expect(await renameDownloadsToTemplate("{channel}/{title}")).toEqual({ renamed: 1, failed: 0 });
      const newBase = "Chan/First [rnMove00001]";
      expect(row("rnMove00001")).toMatchObject({ status: "done", output_base: newBase, path: join(downloads, `${newBase}.mp4`) });
      expect(existsSync(oldPath)).toBe(false);
      expect(existsSync(join(downloads, "old"))).toBe(false);
      expect(readFileSync(join(downloads, `${newBase}.en.vtt`), "utf8")).toBe(".en.vtt");
      expect(existsSync(join(downloads, `${newBase}.nfo`))).toBe(true);
      expect(JSON.parse(readFileSync(join(downloads, `${newBase}.ytz.json`), "utf8")).file).toBe("First [rnMove00001].mp4");
      expect((await previewDownloadRename("{channel}/{title}")).changes).toBe(0);
    });

    test("leaves a download untouched when the target name is taken", async () => {
      video("rnTaken0001", "Taken");
      const oldPath = done("rnTaken0001", "rnTaken0001");
      mkdirSync(join(downloads, "Chan"), { recursive: true });
      writeFileSync(join(downloads, "Chan/Taken [rnTaken0001].mp4"), "someone else");

      expect(await renameDownloadsToTemplate("{channel}/{title}")).toEqual({ renamed: 0, failed: 1 });
      expect(row("rnTaken0001")?.path).toBe(oldPath);
      expect(existsSync(oldPath)).toBe(true);
      expect(readFileSync(join(downloads, "Chan/Taken [rnTaken0001].mp4"), "utf8")).toBe("someone else");
    });
  });

  describe("forget removed downloads", () => {
    test("a cleared mark lets automation queue the video again", async () => {
      video("fgOwn000001", "Own");
      db.prepare("INSERT INTO downloads(video_id,status) VALUES('fgOwn000001','deleted')").run();
      db.prepare("INSERT INTO download_owners(user_id,video_id,source) VALUES(1,'fgOwn000001','feed')").run();
      expect(await enqueueDownload(1, "fgOwn000001", "feed")).toBe(false);
      expect((await listRemovedDownloads(1)).map((item) => item.video_id)).toContain("fgOwn000001");

      expect(await forgetRemovedDownloads(1, ["fgOwn000001"])).toBe(1);
      expect(row("fgOwn000001")).toBeNull();
      expect(await enqueueDownload(1, "fgOwn000001", "feed")).toBe(true);
      expect(row("fgOwn000001")?.status).toBe("queued");
    });

    test("marks held by another profile and finished downloads stay", async () => {
      video("fgOther0001", "Other");
      db.prepare("INSERT INTO downloads(video_id,status) VALUES('fgOther0001','deleted')").run();
      db.prepare("INSERT INTO download_owners(user_id,video_id,source) VALUES(2,'fgOther0001','feed')").run();
      video("fgDone00001", "Done");
      done("fgDone00001", "fgDone00001");

      expect((await listRemovedDownloads(1)).map((item) => item.video_id)).not.toContain("fgOther0001");
      expect(await forgetRemovedDownloads(1, ["fgOther0001", "fgDone00001"])).toBe(0);
      expect(row("fgOther0001")?.status).toBe("deleted");
      expect(row("fgDone00001")?.status).toBe("done");
      expect(await forgetRemovedDownloads(2)).toBe(1);
      expect(row("fgOther0001")).toBeNull();
    });
  });
}
