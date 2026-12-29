import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import sharp from "sharp";
import { runIsolatedTestFile } from "../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_PORTABLE_BACKUP_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("portable backup suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/portableBackup.test.ts", ISOLATION_FLAG);
  });
} else {
const root = mkdtempSync(resolve(tmpdir(), "ytzero-portable-backup-"));
const avatarDir = resolve(root, "avatars");
process.env.DB_PATH = resolve(root, "db", "source.db");
process.env.RESTORE_SESSION_DIR = resolve(root, "sessions");
process.env.AVATAR_DIR = avatarDir;
process.env.TUBE_ARCHIVIST_CONFIG_DIR = resolve(root, "tubearchivist-secrets");

const backup = await import("./portableBackup");
const accessControl = await import("./accessControl");
const permissions = await import("./profilePermissions");
const plugins = await import("./plugins");
const videoCardActions = await import("./videoCardActions");
const tagFilterVisibility = await import("./tagFilterVisibility");
const tubeArchivist = await import("./tubeArchivist");
const { db, setSetting, setUserSetting, getSetting, getUserSetting, SETTING_DEFAULTS } = await import("./db");
const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function asLegacyDownloadsPluginArchive(bytes: Uint8Array): Promise<Uint8Array> {
  const entries = backup.readPortableZip(bytes);
  const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
  const profileDownloads = manifest.sections.find((section: any) => section.id === "profile.downloads");
  const profileSettings = manifest.sections.find((section: any) => section.id === "profile.settings" && section.profileId === profileDownloads.profileId);
  const instancePlugins = manifest.sections.find((section: any) => section.id === "instance.plugins");
  const downloads = JSON.parse(decoder.decode(entries.get(profileDownloads.path)!));
  const settings = JSON.parse(decoder.decode(entries.get(profileSettings.path)!));
  settings.plugins ??= {};
  settings.plugins.downloads = { schemaVersion: 4, payload: { settings: downloads.settings, rules: downloads.rules, playlists: downloads.playlists } };
  entries.set(profileSettings.path, encoder.encode(`${JSON.stringify(settings, null, 2)}\n`));
  const plugins = decoder.decode(entries.get(instancePlugins.path)!).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  plugins.push({ id: "downloads", enabled: downloads.enabled, schemaVersion: 4 });
  entries.set(instancePlugins.path, encoder.encode(`${plugins.map((plugin) => JSON.stringify(plugin)).join("\n")}\n`));
  for (const section of manifest.sections.filter((section: any) => section.id === "profile.downloads" || section.id === "instance.downloads")) entries.delete(section.path);
  manifest.sections = manifest.sections.filter((section: any) => section.id !== "profile.downloads" && section.id !== "instance.downloads");
  for (const section of [profileSettings, instancePlugins]) {
    const content = entries.get(section.path)!;
    section.bytes = content.byteLength;
    const digestInput = content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer;
    const digest = await crypto.subtle.digest("SHA-256", digestInput);
    section.sha256 = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  entries.set("manifest.json", encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`));
  return backup.createZip([...entries].map(([name, content]) => ({ name, bytes: content })));
}

async function asLegacyPlaylistQualityArchive(bytes: Uint8Array): Promise<Uint8Array> {
  const entries = backup.readPortableZip(bytes);
  const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
  for (const section of manifest.sections.filter((item: any) => item.id === "profile.playlists" || item.id === "profile.followed-playlists")) {
    const rows = decoder.decode(entries.get(section.path)!).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    for (const row of rows) {
      if (section.id === "profile.playlists") { delete row.downloadQuality; delete row.videoSort; }
      else { delete row.download_quality; delete row.video_sort; }
    }
    const content = encoder.encode(`${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
    entries.set(section.path, content);
    section.schemaVersion = section.id === "profile.playlists" ? 3 : 2;
    section.bytes = content.byteLength;
    const digestInput = content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer;
    const digest = await crypto.subtle.digest("SHA-256", digestInput);
    section.sha256 = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  entries.set("manifest.json", encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`));
  return backup.createZip([...entries].map(([name, content]) => ({ name, bytes: content })));
}

async function asLegacyProfileSettingsArchive(bytes: Uint8Array): Promise<Uint8Array> {
  const entries = backup.readPortableZip(bytes);
  const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
  for (const section of manifest.sections.filter((item: any) => item.id === "profile.settings")) {
    const document = JSON.parse(decoder.decode(entries.get(section.path)!));
    delete document.settings.ui_font;
    delete document.settings.surface_material;
    delete document.settings.surface_tint;
    delete document.settings.surface_tint_strength;
    delete document.settings.seasonal_theme;
    delete document.settings.seasonal_particles;
    delete document.settings.seasonal_logo;
    delete document.settings.seasonal_theme_hidden;
    delete document.settings.seasonal_theme_schedule;
    const content = encoder.encode(`${JSON.stringify(document, null, 2)}\n`);
    entries.set(section.path, content);
    section.schemaVersion = 16;
    section.bytes = content.byteLength;
    const digestInput = content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer;
    section.sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", digestInput))].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  entries.set("manifest.json", encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`));
  return backup.createZip([...entries].map(([name, content]) => ({ name, bytes: content })));
}

beforeAll(async () => {
  mkdirSync(avatarDir, { recursive: true });
  const avatar = await sharp({ create: { width: 900, height: 500, channels: 4, background: { r: 36, g: 118, b: 210, alpha: 1 } } }).png().toBuffer();
  writeFileSync(resolve(avatarDir, "1.png"), avatar);
  db.prepare("UPDATE users SET avatar='1.png:legacy-token' WHERE id=1").run();
  db.prepare("INSERT INTO channels(channel_id,title,url) VALUES(?,?,?)").run("UCportable", "Portable channel", "https://youtube.com/channel/UCportable");
  db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(1,'UCportable',1)").run();
  db.prepare("INSERT INTO videos(video_id,channel_id,title,external) VALUES('portable001','UCportable','Portable video',1)").run();
  db.prepare("UPDATE videos SET short_check_attempts=17, short_check_attempted_at=?, short_check_next_attempt_at=? WHERE video_id='portable001'")
    .run("SHORT_CHECK_ATTEMPT_SENTINEL", "SHORT_CHECK_NEXT_SENTINEL");
  db.prepare("INSERT INTO history(user_id,video_id,watched_at) VALUES(1,'portable001','2026-07-25 10:00:00')").run();
});

afterAll(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe("portable backup ZIP security", () => {
  test("round-trips UTF-8 entries", () => {
    const zip = backup.createZip([
      { name: "manifest.json", bytes: new TextEncoder().encode('{"name":"żółć"}') },
      { name: "instance/settings.json", bytes: new TextEncoder().encode("{}") },
    ]);
    expect(new TextDecoder().decode(backup.readPortableZip(zip).get("manifest.json"))).toContain("żółć");
  });

  test("rejects traversal and duplicate entries", () => {
    expect(() => backup.readPortableZip(backup.createZip([{ name: "manifest.json", bytes: new Uint8Array() }, { name: "../secret", bytes: new Uint8Array() }]))).toThrow("unsafe archive path");
    expect(() => backup.readPortableZip(backup.createZip([{ name: "manifest.json", bytes: new Uint8Array() }, { name: "manifest.json", bytes: new Uint8Array() }]))).toThrow("duplicate archive entry");
  });
});

describe("portable backup classification and restore", () => {
  test("playlist sorting round-trips, remains scoped, and supports archives without preferences", async () => {
    const profile = (await backup.backupOptions()).profiles[0]!;
    db.prepare("INSERT INTO channel_playlists(playlist_id,channel_id,title) VALUES('PL-sort-backup','UCportable','Sorting')").run();
    db.prepare("INSERT INTO user_followed_playlists(user_id,playlist_id,video_sort) VALUES(1,'PL-sort-backup','title-desc')").run();
    const target = db.prepare("INSERT INTO users(name,portable_uuid) VALUES('Sorting restore',?) RETURNING id").get(crypto.randomUUID()) as { id: number };
    const read = () => db.prepare("SELECT video_sort FROM user_followed_playlists WHERE user_id=? AND playlist_id='PL-sort-backup'").get(target.id);
    const restore = async (zip: Uint8Array, strategy: "merge" | "replace" = "merge", sections = ["profile.followed-playlists"]) => {
      const analyzed = await backup.analyzePortableBackup(1, zip);
      const plan = await backup.planPortableRestore(1, analyzed.sessionId, {
        mappings: { [profile.id]: { action: "merge", targetProfileId: target.id } }, sections, strategy,
      });
      await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);
    };
    try {
      const zip = await backup.createPortableBackup({ profiles: [profile.id], sections: ["profile.followed-playlists"] });
      await restore(zip); await restore(zip);
      expect(read()).toEqual({ video_sort: "title-desc" });
      expect(db.prepare("SELECT count(*) AS count FROM user_followed_playlists WHERE user_id=?").get(target.id)).toEqual({ count: 1 });
      db.prepare("UPDATE user_followed_playlists SET video_sort='newest' WHERE user_id=?").run(target.id);
      await restore(zip, "replace"); expect(read()).toEqual({ video_sort: "title-desc" });
      const excluded = await backup.createPortableBackup({ profiles: [profile.id], sections: ["profile.settings"] });
      expect([...backup.readPortableZip(excluded).values()].map((bytes) => decoder.decode(bytes)).join("\n")).not.toContain('"video_sort"');
      await restore(excluded, "replace", ["profile.settings"]); expect(read()).toEqual({ video_sort: "title-desc" });
      for (const version of [1, 2, 3]) {
        const entries = backup.readPortableZip(zip);
        const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
        const section = manifest.sections.find((item: any) => item.id === "profile.followed-playlists");
        const rows = decoder.decode(entries.get(section.path)!).trim().split("\n").map((line) => JSON.parse(line));
        for (const row of rows) delete row.video_sort;
        const bytes = encoder.encode(rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
        entries.set(section.path, bytes); section.schemaVersion = version; section.bytes = bytes.length;
        section.sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
        entries.set("manifest.json", encoder.encode(JSON.stringify(manifest)));
        const legacy = backup.createZip([...entries].map(([name, bytes]) => ({ name, bytes })));
        db.prepare("UPDATE user_followed_playlists SET video_sort='newest' WHERE user_id=?").run(target.id);
        await restore(legacy); expect(read()).toEqual({ video_sort: "newest" });
        await restore(legacy, "replace"); expect(read()).toEqual({ video_sort: "oldest" });
      }
      expect(db.prepare("SELECT video_sort FROM user_followed_playlists WHERE user_id=1 AND playlist_id='PL-sort-backup'").get()).toEqual({ video_sort: "title-desc" });
    } finally {
      db.prepare("DELETE FROM users WHERE id=?").run(target.id);
      db.prepare("DELETE FROM channel_playlists WHERE playlist_id='PL-sort-backup'").run();
    }
  });

  test("excludes public-share policy and bearer links", async () => {
    const token = "PUBLIC_SHARE_TOKEN_SENTINEL_1234567890";
    const timestamp = "PUBLIC_SHARE_POLICY_SENTINEL";
    db.prepare("UPDATE public_share_policy SET enabled=1,updated_at=? WHERE singleton=1").run(timestamp);
    db.prepare(`INSERT INTO public_shares(id,token,owner_user_id,resource_type,resource_id,allow_local_media,created_at,updated_at)
      VALUES('public-share-sentinel',?,1,'video','portable001',1,?,?)`).run(token, timestamp, timestamp);
    const zip = await backup.createPortableBackup({ preset: "full" });
    const archiveText = [...backup.readPortableZip(zip).values()].map((bytes) => decoder.decode(bytes)).join("\n");
    expect(archiveText).not.toContain(token);
    expect(archiveText).not.toContain(timestamp);
    expect(archiveText).not.toContain("public-share-sentinel");
  });

  test("excludes rebuildable Shorts retry metadata", async () => {
    const zip = await backup.createPortableBackup({ preset: "full" });
    const archiveText = [...backup.readPortableZip(zip).values()].map((bytes) => decoder.decode(bytes)).join("\n");
    expect(archiveText).not.toContain("SHORT_CHECK_ATTEMPT_SENTINEL");
    expect(archiveText).not.toContain("SHORT_CHECK_NEXT_SENTINEL");
    expect(archiveText).not.toContain('"short_check_attempts"');
  });

  test("excludes the machine-bound YouTube traffic budget", async () => {
    const sentinel = "YOUTUBE_TRAFFIC_STATE_SENTINEL";
    db.prepare("INSERT INTO settings(key,value) VALUES('youtube_traffic_state',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(JSON.stringify({ rate: 7, ceiling: null, lastRefusalAt: null, buckets: [], events: [{ kind: sentinel }] }));
    const zip = await backup.createPortableBackup({ preset: "full" });
    const archiveText = [...backup.readPortableZip(zip).values()].map((bytes) => decoder.decode(bytes)).join("\n");
    expect(archiveText).not.toContain(sentinel);
    expect(archiveText).not.toContain("youtube_traffic_state");
  });

  test("registry contains no secret section", async () => {
    expect(backup.BACKUP_SECTIONS.some((section) => section.sensitivity === "secret")).toBe(false);
    expect((await backup.backupOptions()).exclusions.join(" ")).toContain("passkeys");
  });

  test("exports only safe TubeArchivist policy and excludes connection/cache sentinels", async () => {
    const secret = "TA_SECRET_SENTINEL_8d197";
    const baseUrl = "http://TA_MACHINE_SENTINEL.local:8000";
    const metadata = "TA_CACHE_SENTINEL_94ac3";
    tubeArchivist.saveTubeArchivistConfig({ baseUrl, token: secret });
    await plugins.setPluginSettings(1, "tubearchivist", { sync_interval_minutes: "360", sync_watched: 0 });
    db.prepare("INSERT INTO channels(channel_id,title) VALUES('UCtaBackup','TA backup')").run();
    db.prepare("INSERT INTO videos(video_id,channel_id,title) VALUES('taBackup01','UCtaBackup','TA backup video')").run();
    db.prepare("INSERT INTO tube_archivist_items(video_id,media_url,metadata_json) VALUES(?,?,?)").run("taBackup01", "/media/TA_PATH_SENTINEL.mp4", JSON.stringify({ metadata }));
    const zip = await backup.createPortableBackup({ preset: "full" });
    const archiveText = [...backup.readPortableZip(zip).values()].map((bytes) => decoder.decode(bytes)).join("\n");
    expect(archiveText).not.toContain(secret);
    expect(archiveText).not.toContain(baseUrl);
    expect(archiveText).not.toContain(metadata);
    expect(archiveText).not.toContain("TA_PATH_SENTINEL");
    expect(archiveText).toContain('"sync_interval_minutes":"360"');
    expect(archiveText).toContain('"sync_watched":0');
  });

  test("excludes the machine-local yt-dlp update policy and scheduler state", async () => {
    await setSetting("ytdlp_update_channel", "YTDLP_CHANNEL_SENTINEL");
    await setSetting("ytdlp_update_interval_days", "YTDLP_INTERVAL_SENTINEL");
    await setSetting("ytdlp_update_last_attempt_at", "YTDLP_ATTEMPT_SENTINEL");
    const zip = await backup.createPortableBackup({ preset: "full" });
    const archiveText = [...backup.readPortableZip(zip).values()].map((bytes) => decoder.decode(bytes)).join("\n");
    expect(archiveText).not.toContain("YTDLP_CHANNEL_SENTINEL");
    expect(archiveText).not.toContain("YTDLP_INTERVAL_SENTINEL");
    expect(archiveText).not.toContain("YTDLP_ATTEMPT_SENTINEL");
  });

  test("round-trips the Shorts feed mode and per-channel opt-in", async () => {
    const options = await backup.backupOptions();
    const profile = options.profiles[0];
    await setUserSetting(1, "show_shorts", "disabled");
    db.prepare("UPDATE user_channels SET shorts_feed_visibility='show' WHERE user_id=1 AND channel_id='UCportable'").run();
    const zip = await backup.createPortableBackup({ preset: "setup", profiles: [profile.id] });

    await setUserSetting(1, "show_shorts", "0");
    db.prepare("UPDATE user_channels SET shorts_feed_visibility='default' WHERE user_id=1 AND channel_id='UCportable'").run();

    const analyzed = await backup.analyzePortableBackup(1, zip);
    const mappings = { [profile.id]: { action: "merge" as const, targetProfileId: 1 } };
    const plan = await backup.planPortableRestore(1, analyzed.sessionId, {
      mappings,
      sections: analyzed.manifest.sections.map((section) => section.id),
      strategy: "merge",
    });
    await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);

    expect(getUserSetting(1, "show_shorts")).toBe("disabled");
    expect((db.prepare("SELECT shorts_feed_visibility FROM user_channels WHERE user_id=1 AND channel_id='UCportable'").get() as any)?.shorts_feed_visibility).toBe("show");
  });

  test("round-trips tag filter-bar visibility only with the tags section", async () => {
    const profile = (await backup.backupOptions()).profiles[0];
    const tagUuid = crypto.randomUUID();
    db.prepare("INSERT INTO tags(name,color,user_id,portable_uuid) VALUES('Hidden filter tag','#7c5cff',1,?)").run(tagUuid);
    await setUserSetting(1, tagFilterVisibility.TAG_FILTER_VISIBILITY_SETTING, JSON.stringify([tagUuid]));

    const configuration = await backup.createPortableBackup({ preset: "configuration", profiles: [profile.id] });
    expect([...backup.readPortableZip(configuration).values()].map((value) => decoder.decode(value)).join("\n")).not.toContain(tagUuid);

    const zip = await backup.createPortableBackup({ preset: "setup", profiles: [profile.id] });
    const entries = backup.readPortableZip(zip);
    const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
    const section = manifest.sections.find((item: any) => item.id === "profile.tags" && item.profileId === profile.id);
    expect(section.schemaVersion).toBe(2);
    expect(decoder.decode(entries.get(section.path)!)).toContain('"hiddenFromFilters":true');

    await setUserSetting(1, tagFilterVisibility.TAG_FILTER_VISIBILITY_SETTING, "[]");
    const analyzed = await backup.analyzePortableBackup(1, zip);
    const plan = await backup.planPortableRestore(1, analyzed.sessionId, {
      mappings: { [profile.id]: { action: "merge" as const, targetProfileId: 1 } },
      sections: analyzed.manifest.sections.map((item) => item.id),
      strategy: "merge",
    });
    await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);
    expect(tagFilterVisibility.hiddenFilterTagUuids(1).has(tagUuid)).toBe(true);
  });

  test("round-trips resume playback context with portable tag identifiers", async () => {
    const options = await backup.backupOptions();
    const profile = options.profiles[0];
    const tagUuid = crypto.randomUUID();
    const tagId = Number(db.prepare("INSERT INTO tags(name,color,user_id,portable_uuid) VALUES(?,?,1,?) RETURNING id").run("Portable resume tag", "#7c5cff", tagUuid).lastInsertRowid);
    const context = { version: 1, kind: "feed", tags: [tagId], showAll: false, sort: "arrival" };
    db.prepare(`INSERT INTO user_videos(user_id,video_id,watch_position,watch_duration,playback_context_json) VALUES(1,'portable001',123.5,600,?)
      ON CONFLICT(user_id,video_id) DO UPDATE SET playback_context_json=excluded.playback_context_json,watch_position=123.5,watch_duration=600`)
      .run(JSON.stringify(context));

    const zip = await backup.createPortableBackup({ preset: "full", profiles: [profile.id] });
    const entries = backup.readPortableZip(zip);
    const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
    const section = manifest.sections.find((item: any) => item.id === "profile.video-state" && item.profileId === profile.id);
    const exported = decoder.decode(entries.get(section.path)!).trim().split("\n").map((line) => JSON.parse(line))
      .find((row) => row.video_id === "portable001");
    expect(exported.playbackContext).toEqual({ version: 1, kind: "feed", tagUuids: [tagUuid], showAll: false, sort: "arrival" });
    expect(exported.watch_position).toBe(123.5);
    expect(exported.watch_duration).toBe(600);
    expect(JSON.stringify(exported)).not.toContain(`\"tags\":[${tagId}]`);

    db.prepare("UPDATE user_videos SET playback_context_json=NULL,watch_position=0,watch_duration=0 WHERE user_id=1 AND video_id='portable001'").run();
    const analyzed = await backup.analyzePortableBackup(1, zip);
    const mappings = { [profile.id]: { action: "merge" as const, targetProfileId: 1 } };
    const plan = await backup.planPortableRestore(1, analyzed.sessionId, {
      mappings,
      sections: analyzed.manifest.sections.map((item) => item.id),
      strategy: "merge",
    });
    await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);

    const restored = db.prepare("SELECT playback_context_json,watch_position,watch_duration FROM user_videos WHERE user_id=1 AND video_id='portable001'").get() as { playback_context_json: string; watch_position: number; watch_duration: number };
    expect(JSON.parse(restored.playback_context_json)).toEqual(context);
    expect(restored.watch_position).toBe(123.5);
    expect(restored.watch_duration).toBe(600);
  });

  test("native playback capabilities and their parent sessions are excluded from portable backups", async () => {
    const { mediaTickets } = await import("./nativePlayback");
    const sessionToken = "native-playback-session-must-not-be-portable";
    const ticket = mediaTickets.issue({ userId: 1, videoId: "portable001", sessionToken, kind: "file" });
    try {
      const profile = (await backup.backupOptions()).profiles[0];
      const zip = await backup.createPortableBackup({ preset: "full", profiles: [profile.id] });
      const content = [...backup.readPortableZip(zip).values()].map((value) => decoder.decode(value)).join("\n");
      expect(content).not.toContain(ticket);
      expect(content).not.toContain(sessionToken);
      expect(content).not.toContain("media_ticket");
    } finally {
      mediaTickets.revoke(ticket);
    }
  });

  test("round-trips profile bookmarks idempotently and excludes them from setup backups", async () => {
    const profile = (await backup.backupOptions()).profiles[0];
    const bookmarkUuid = crypto.randomUUID();
    db.prepare("INSERT INTO bookmarks(portable_uuid,user_id,video_id,position_seconds,description,created_at,updated_at) VALUES(?,1,'portable001',123.4,'Portable bookmark','2026-08-01 10:00:00','2026-08-02 11:00:00')")
      .run(bookmarkUuid);

    const setup = await backup.createPortableBackup({ preset: "setup", profiles: [profile.id] });
    expect([...backup.readPortableZip(setup).values()].map((value) => decoder.decode(value)).join("\n")).not.toContain("Portable bookmark");

    const zip = await backup.createPortableBackup({ preset: "full", profiles: [profile.id] });
    const entries = backup.readPortableZip(zip);
    const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
    const section = manifest.sections.find((item: any) => item.id === "profile.bookmarks" && item.profileId === profile.id);
    expect(section.schemaVersion).toBe(1);
    expect(decoder.decode(entries.get(section.path)!)).toContain(bookmarkUuid);

    db.prepare("DELETE FROM bookmarks WHERE user_id=1").run();
    for (let attempt = 0; attempt < 2; attempt++) {
      const analyzed = await backup.analyzePortableBackup(1, zip);
      const plan = await backup.planPortableRestore(1, analyzed.sessionId, {
        mappings: { [profile.id]: { action: "merge" as const, targetProfileId: 1 } },
        sections: analyzed.manifest.sections.map((item) => item.id),
        strategy: "merge",
      });
      await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);
    }
    expect(db.prepare("SELECT portable_uuid,position_seconds,description,created_at,updated_at FROM bookmarks WHERE user_id=1 AND video_id='portable001'").get()).toEqual({
      portable_uuid: bookmarkUuid,
      position_seconds: 123.4,
      description: "Portable bookmark",
      created_at: "2026-08-01 10:00:00",
      updated_at: "2026-08-02 11:00:00",
    });
    expect((db.prepare("SELECT COUNT(*) AS n FROM bookmarks WHERE user_id=1 AND video_id='portable001'").get() as { n: number }).n).toBe(1);
  });

  test("configuration export excludes authentication values and runtime tables", async () => {
    // Even accidental server copies of device-only TV state must stay outside
    // the allowlisted settings adapter. Real values live only on the TV.
    for (const key of ["ytzero.tv.system-profiles-enabled.v1", "ytzero.tv.preferred-profile.v1", "ytzero.tv.connection.v1", "ytzero.tv.personal-connection.v1"]) {
      setSetting(key, "APPLE-TV-LOCAL-STATE-DO-NOT-EXPORT");
    }
    setSetting("auth_oidc_client_secret", "DO-NOT-EXPORT-THIS");
    setSetting("auth_shared_password_hash", "HASH-DO-NOT-EXPORT");
    setSetting("auth_hide_other_profiles", "1");
    setSetting("auth_oidc_role_mappings", '{"mappings":[{"group":"BACKUP-EXTERNAL-GROUP-DO-NOT-EXPORT","role_uuid":"role"}],"fallback_role_uuid":null}');
    setSetting("auth_proxy_groups_header", "BACKUP-GROUPS-HEADER-DO-NOT-EXPORT");
    setSetting("child_lock_enabled", "1");
    setSetting("child_lock_pin_hash", "CHILD-PIN-HASH-DO-NOT-EXPORT");
    setSetting("profile_admin_only_areas", '["settings","profiles"]');
    db.prepare("UPDATE users SET oidc_subject = ?, oidc_issuer = ?, oidc_sub = ?, is_admin = 1 WHERE id = 1")
      .run("profile-identity-do-not-export@example.com", "https://issuer-do-not-export.example", "BOUND-SUBJECT-DO-NOT-EXPORT");
    db.prepare("UPDATE channels SET feed_refresh_attempted_at = ?, feed_refresh_failures = ? WHERE channel_id = 'UCportable'")
      .run("2099-12-31 23:59:58", 987654321);
    db.prepare(`INSERT INTO channel_posts(post_id,channel_id,body,url) VALUES('cache-post-do-not-export','UCportable','COMMUNITY-CACHE-DO-NOT-EXPORT','https://youtube.com/post/cache-post-do-not-export')`).run();
    db.prepare(`INSERT INTO channel_post_sync_state(channel_id,last_attempted_at,last_success_at,last_error) VALUES('UCportable','2099-12-31T23:59:57.000Z','2099-12-31T23:59:57.000Z','POST-SYNC-ERROR-DO-NOT-EXPORT')`).run();
    db.prepare("INSERT INTO auth_flows(id,value,user_id,nonce,expires_at) VALUES(?,?,?,?,?)")
      .run("tv-backup-flow", "tv-device:TV-CODE-DO-NOT-EXPORT", 1, '{"kind":"tv-device","approved":true}', "2099-12-31 23:59:59");
    const options = await backup.backupOptions();
    const zip = await backup.createPortableBackup({ preset: "configuration", profiles: options.profiles.map((profile) => profile.id) });
    const serialized = [...backup.readPortableZip(zip).values()].map((value) => new TextDecoder().decode(value)).join("\n");
    expect(serialized).not.toContain("DO-NOT-EXPORT-THIS");
    expect(serialized).not.toContain("APPLE-TV-LOCAL-STATE-DO-NOT-EXPORT");
    expect(serialized).not.toContain("ytzero.tv.");
    expect(serialized).not.toContain("HASH-DO-NOT-EXPORT");
    expect(serialized).not.toContain("auth_hide_other_profiles");
    expect(serialized).not.toContain("BACKUP-EXTERNAL-GROUP-DO-NOT-EXPORT");
    expect(serialized).not.toContain("BACKUP-GROUPS-HEADER-DO-NOT-EXPORT");
    expect(serialized).not.toContain("CHILD-PIN-HASH-DO-NOT-EXPORT");
    expect(serialized).not.toContain("child_lock_enabled");
    expect(serialized).toContain("instance.access-control");
    expect(serialized).not.toContain("profile_admin_only_areas");
    expect(serialized).toContain('"appearance"');
    expect(serialized).not.toContain("profile-identity-do-not-export@example.com");
    expect(serialized).not.toContain("issuer-do-not-export");
    expect(serialized).not.toContain("BOUND-SUBJECT-DO-NOT-EXPORT");
    expect(serialized).not.toContain('"is_admin"');
    expect(serialized).not.toContain("2099-12-31 23:59:58");
    expect(serialized).not.toContain("987654321");
    expect(serialized).not.toContain("COMMUNITY-CACHE-DO-NOT-EXPORT");
    expect(serialized).not.toContain("POST-SYNC-ERROR-DO-NOT-EXPORT");
    expect(serialized).not.toContain("auth_sessions");
    expect(serialized).not.toContain("TV-CODE-DO-NOT-EXPORT");
    for (const transientTable of ["auth_flows", "child_lock_sessions", "playback_activity", "child_pin_failures", "app_events", "cluster_instances"]) {
      expect(serialized).not.toContain(transientTable);
    }
    expect(serialized).not.toContain("download_cookie");
  });

  test("round-trips the user-defined permission role order", async () => {
    await accessControl.ensureAccessControl();
    const originalIds = (await accessControl.accessControlSnapshot()).groups.map((group) => group.id);
    const desiredIds = [...originalIds].reverse();
    for (const [order, id] of desiredIds.entries()) db.prepare("UPDATE permission_groups SET sort_order=? WHERE id=?").run(order, id);

    const zip = await backup.createPortableBackup({ preset: "configuration" });
    const entries = backup.readPortableZip(zip);
    const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
    const section = manifest.sections.find((item: any) => item.id === "instance.access-control");
    expect(section.schemaVersion).toBe(2);
    const document = JSON.parse(decoder.decode(entries.get(section.path)!));
    expect(document.groups.map((group: any) => group.order)).toEqual(desiredIds.map((_, index) => index));

    for (const [order, id] of originalIds.entries()) db.prepare("UPDATE permission_groups SET sort_order=? WHERE id=?").run(order, id);
    const analyzed = await backup.analyzePortableBackup(1, zip);
    const mappings = Object.fromEntries(analyzed.manifest.profiles.map((profile: any) => [profile.id, { action: "skip" as const }]));
    const plan = await backup.planPortableRestore(1, analyzed.sessionId, { mappings, sections: ["instance.access-control"], strategy: "merge" });
    await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);
    expect((db.prepare("SELECT id FROM permission_groups ORDER BY sort_order,id").all() as Array<{ id: number }>).map((group) => group.id)).toEqual(desiredIds);
  });

  test("round-trips the opt-in Watch together setting and accepts a v2 Social payload", async () => {
    const options = await backup.backupOptions();
    const profile = options.profiles[0];
    const adapter = plugins.PLUGIN_BACKUP_ADAPTERS.find((item) => item.id === "social" && item.scope === "instance");
    expect(adapter?.schemaVersion).toBe(3);
    if (!adapter) throw new Error("Social instance backup adapter is missing");

    try {
      await plugins.setPluginSettings(1, "social", { watch_together_enabled: 1 });
      const zip = await backup.createPortableBackup({ preset: "configuration", profiles: [profile.id] });
      const entries = backup.readPortableZip(zip);
      const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
      const instancePlugins = manifest.sections.find((section: any) => section.id === "instance.plugins");
      const rows = decoder.decode(entries.get(instancePlugins.path)!).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
      const socialRow = rows.find((row: any) => row.id === "social");
      expect(socialRow.schemaVersion).toBe(3);
      expect(socialRow.payload.settings.watch_together_enabled).toBe(1);

      await plugins.setPluginSettings(1, "social", { watch_together_enabled: 0 });
      const analyzed = await backup.analyzePortableBackup(1, zip);
      const mappings = { [profile.id]: { action: "merge" as const, targetProfileId: 1 } };
      const plan = await backup.planPortableRestore(1, analyzed.sessionId, { mappings, sections: analyzed.manifest.sections.map((section) => section.id), strategy: "merge" });
      await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);
      expect((await plugins.getPluginSettings(1, "social")).settings.watch_together_enabled).toBe(1);

      const legacyPayload = structuredClone(socialRow.payload);
      delete legacyPayload.settings.watch_together_enabled;
      await adapter.restore(1, legacyPayload);
      expect((await plugins.getPluginSettings(1, "social")).settings.watch_together_enabled).toBe(1);
    } finally {
      await plugins.setPluginSettings(1, "social", { watch_together_enabled: 0 });
    }
  });

  test("exports only portable search-suggestion preferences and restores older payloads", async () => {
    const adapter = plugins.PLUGIN_BACKUP_ADAPTERS.find((item) => item.id === "search-suggest" && item.scope === "profile");
    if (!adapter) throw new Error("Search suggestions backup adapter is missing");
    await plugins.setPluginSettings(1, "search-suggest", { language: "ja", limit: 8 });
    const options = await backup.backupOptions();
    const zip = await backup.createPortableBackup({ preset: "configuration", profiles: [options.profiles[0].id] });
    const entries = backup.readPortableZip(zip);
    const manifest: { sections: { id: string; path: string }[] } = JSON.parse(decoder.decode(entries.get("manifest.json")!));
    const section = manifest.sections.find((item) => item.id === "profile.settings");
    if (!section) throw new Error("Profile settings are missing from portable backup");
    const document: { plugins: Record<string, { schemaVersion: number; payload: unknown }> } = JSON.parse(decoder.decode(entries.get(section.path)!));
    expect(document.plugins["search-suggest"]).toEqual({ schemaVersion: 1, payload: { settings: { language: "ja", limit: 8 } } });
    expect(JSON.stringify(document)).not.toContain("suggestqueries");
    await plugins.setPluginSettings(1, "search-suggest", { language: "en", limit: 3 });
    await adapter.restore(1, document.plugins["search-suggest"].payload);
    expect((await plugins.getPluginSettings(1, "search-suggest")).settings).toEqual({ language: "ja", limit: 8 });
    await adapter.restore(1, {});
    expect((await plugins.getPluginSettings(1, "search-suggest")).settings).toEqual({ language: "auto", limit: 5 });
  });

  test("restores downloads settings from backups created before downloads became a core feature", async () => {
    const options = await backup.backupOptions();
    const profile = options.profiles[0];
    db.prepare("INSERT INTO download_settings(user_id,key,value) VALUES(1,'enabled','1'),(1,'compatible_format','1'),(1,'download_live_archives','1') ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value").run();
    const current = await backup.createPortableBackup({ preset: "configuration", profiles: [profile.id] });
    const legacy = await asLegacyDownloadsPluginArchive(current);
    db.prepare("UPDATE download_settings SET value='0' WHERE user_id=1 AND key IN ('enabled','compatible_format','download_live_archives')").run();
    const analyzed = await backup.analyzePortableBackup(1, legacy);
    const mappings = { [profile.id]: { action: "merge" as const, targetProfileId: 1 } };
    const plan = await backup.planPortableRestore(1, analyzed.sessionId, { mappings, sections: analyzed.manifest.sections.map((section) => section.id), strategy: "merge" });
    await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);
    expect(db.prepare("SELECT key,value FROM download_settings WHERE user_id=1 AND key IN ('enabled','compatible_format','download_live_archives') ORDER BY key").all())
      .toEqual([{ key: "compatible_format", value: "1" }, { key: "download_live_archives", value: "1" }, { key: "enabled", value: "1" }]);
  });

  test("round-trips download preferences and defaults newer fields for older payloads", async () => {
    const downloads = await import("./downloadBackup");
    const options = await backup.backupOptions();
    const profile = options.profiles[0];
    db.prepare("INSERT INTO download_settings(user_id,key,value) VALUES(1,'keep_downloads','1'),(1,'default_player','direct') ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value").run();
    const zip = await backup.createPortableBackup({ preset: "configuration", profiles: [profile.id] });
    const entries = backup.readPortableZip(zip);
    const manifest = JSON.parse(decoder.decode(entries.get("manifest.json")!));
    const section = manifest.sections.find((item: any) => item.id === "profile.downloads");
    expect(section.schemaVersion).toBe(5);
    expect(JSON.parse(decoder.decode(entries.get(section.path)!)).settings.keep_downloads).toBe(1);
    expect(JSON.parse(decoder.decode(entries.get(section.path)!)).settings.default_player).toBe("direct");

    db.prepare("UPDATE download_settings SET value='0' WHERE user_id=1 AND key='keep_downloads'").run();
    db.prepare("UPDATE download_settings SET value='youtube' WHERE user_id=1 AND key='default_player'").run();
    await downloads.restoreDownloadPreferences(1, JSON.parse(decoder.decode(entries.get(section.path)!)));
    expect(db.prepare("SELECT value FROM download_settings WHERE user_id=1 AND key='keep_downloads'").get()).toEqual({ value: "1" });
    expect(db.prepare("SELECT value FROM download_settings WHERE user_id=1 AND key='default_player'").get()).toEqual({ value: "direct" });

    db.prepare("UPDATE download_settings SET value='1' WHERE user_id=1 AND key='keep_downloads'").run();
    await downloads.restoreDownloadPreferences(1, { settings: { retention_days: 30 } });
    expect(db.prepare("SELECT value FROM download_settings WHERE user_id=1 AND key='keep_downloads'").get()).toEqual({ value: "0" });
    expect(db.prepare("SELECT value FROM download_settings WHERE user_id=1 AND key='default_player'").get()).toEqual({ value: "youtube" });
  });

  test("analyze is read-only and repeated merge restore is idempotent", async () => {
    const options = await backup.backupOptions();
    const profile = options.profiles[0];
    db.prepare("UPDATE channels SET manual_status='banned' WHERE channel_id='UCportable'").run();
    db.prepare(`UPDATE channels SET refresh_schedule_days='[1,3]', refresh_schedule_time='["08:02","18:02"]' WHERE channel_id='UCportable'`).run();
    setUserSetting(1, "player_screenshot_filename", "{title}_{timestamp_ms}");
    setUserSetting(1, "enhance_frame_fps", "60");
    setUserSetting(1, "player_speed_options", '["2.3","2.75"]');
    setUserSetting(1, "watch_autoplay_on_load", "1");
    setUserSetting(1, "feed_sort", "arrival");
    setUserSetting(1, "keep_watched_in_feed", "1");
    setUserSetting(1, "feed_day_dividers", "1");
    setUserSetting(1, "scheduled_progress_placement", "both");
    setUserSetting(1, "watch_comments_limit", "500");
    setUserSetting(1, "youtube_title_language", "fr");
    setUserSetting(1, "player_hl", "profile");
    setUserSetting(1, "player_cc_lang", "fr");
    db.prepare("UPDATE videos SET title='Titre traduit', uploader_title='Uploader title' WHERE video_id='portable001'").run();
    setUserSetting(1, "video_card_actions", "delay");
    const cardActionButtons = '{"version":1,"actions":[{"id":"playlist","hidden":false},{"id":"schedule","hidden":true},{"id":"download","hidden":false},{"id":"archive","hidden":false},{"id":"watched","hidden":false},{"id":"restore","hidden":false},{"id":"remove","hidden":false}]}';
    setUserSetting(1, "video_card_action_buttons", cardActionButtons);
    const cardSwipeDevices = '{"version":1,"devices":["desktop","tablet"]}';
    setUserSetting(1, "video_card_swipe_devices", cardSwipeDevices);
    setUserSetting(1, "video_card_preview", "downloaded");
    const keyboardShortcuts = '{"version":1,"bindings":{"togglePlay":"KeyX","toggleMute":null}}';
    setUserSetting(1, "keyboard_shortcuts", keyboardShortcuts);
    setUserSetting(1, "dearrow_titles_enabled", "1");
    setUserSetting(1, "dearrow_thumbnails_enabled", "1");
    setUserSetting(1, "child_watching_monitor_enabled", "0");
    setUserSetting(1, "channel_posts_tab", "1");
    setUserSetting(1, "watch_show_comments", "auto");
    setUserSetting(1, "channel_open_sync", "recent");
    setUserSetting(1, "audio_track", "original");
    setUserSetting(1, "video_title", "original");
    setUserSetting(1, "ui_font", "Noto Sans JP");
    setUserSetting(1, "surface_material", "nacre");
    setUserSetting(1, "surface_tint", "#3EA6FF");
    setUserSetting(1, "surface_tint_strength", "27");
    setUserSetting(1, "seasonal_theme", "halloween");
    setUserSetting(1, "seasonal_particles", "topbar");
    setUserSetting(1, "seasonal_logo", "0");
    setUserSetting(1, "seasonal_theme_hidden", '["rain","pride","bogus","rain"]');
    setUserSetting(1, "seasonal_theme_schedule", '{"winter":{"from":"12-01","to":"02-29"},"bogus":null,"christmas":null,"easter":{"before":3,"after":99},"halloween":{"from":"13-40","to":"10-31"}}');
    db.prepare("INSERT INTO notification_preferences(user_id,kind,source_id,enabled) VALUES(1,'*','',1),(1,'playlist_video','PLportable',0),(1,'channel_video','UCportable',1),(1,'tag_rule','',1),(1,'tag_rule','4242',0)").run();
    await plugins.setPluginSettings(1, "notifications", { provider: "apprise" });
    await setSetting("plugin_notifications_apprise_server_url", "http://apprise-secret@apprise.portable:8000");
    await setSetting("plugin_notifications_public_base_url", "https://ytzero.portable");
    db.prepare("INSERT INTO notification_delivery(user_id,provider,enabled,targets) VALUES(1,'apprise',1,'tgram://secret-token/4242')").run();
    db.prepare("INSERT INTO channel_playlists(playlist_id,channel_id,title,thumbnail) VALUES('PLportable','UCportable','Portable followed playlist','')").run();
    db.prepare("INSERT INTO user_followed_playlists(user_id,playlist_id,offline_policy,download_quality) VALUES(1,'PLportable','keep','720')").run();
    db.prepare("INSERT INTO download_settings(user_id,key,value) VALUES(1,'enabled','1'),(1,'compatible_format','1'),(1,'download_live_archives','1'),(1,'prefetch_next_playlist_video','1'),(1,'download_schedule_enabled','1'),(1,'download_schedule_days','1,3,5'),(1,'download_schedule_start','23:00'),(1,'download_schedule_end','07:00') ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value").run();
    await setSetting("downloads_output_template", "portable/{id}");
    setSetting("profile_admin_only_areas", '["channels","plugins"]');
    setSetting("timezone", "Europe/London");
    const ruleUuid = crypto.randomUUID();
    db.prepare(`INSERT INTO download_rules(portable_uuid,user_id,name,source_mode,channel_ids_json,include_keywords_json,exclude_keywords_json,backfill_mode,min_duration_seconds,max_duration_seconds)
      VALUES(?, 1, 'Portable downloads', 'selected', '["UCportable"]', '["episode"]', '["trailer"]', 'all', 300, 1800)`).run(ruleUuid);
    const playlistUuid = crypto.randomUUID();
    const playlist = db.prepare("INSERT INTO user_playlists(name,user_id,portable_uuid,offline_policy,download_quality,video_sort) VALUES('Portable playlist',1,?,'keep','1080','added-oldest') RETURNING id").get(playlistUuid) as { id: number };
    db.prepare("INSERT INTO user_playlist_videos(playlist_id,video_id,added_at,position) VALUES(?,'portable001','2024-02-03 04:05:06',7)").run(playlist.id);
    const socialPostId = "64f616b4-fda8-4f31-a9da-5646bbf2a311";
    const socialCommentId = "15142485-66a7-4700-871f-173fd9be74d0";
    db.prepare("INSERT INTO social_posts(id,author_user_id,video_id,body) VALUES(?,1,'portable001','Sprawdź @Default')").run(socialPostId);
    db.prepare("INSERT INTO social_comments(id,post_id,author_user_id,body) VALUES(?,?,1,'Dobry film')").run(socialCommentId, socialPostId);
    db.prepare("INSERT INTO social_reactions(post_id,user_id,reaction_key) VALUES(?,1,'🤯')").run(socialPostId);
    db.prepare("INSERT INTO social_reactions(post_id,user_id,reaction_key) VALUES(?,1,'👨‍👩‍👧‍👦')").run(socialPostId);
    db.prepare("INSERT INTO social_recent_emojis(user_id,reaction_key,used_at) VALUES(1,'👨‍👩‍👧‍👦',2),(1,'🤯',1)").run();
    db.prepare("INSERT INTO plugin_state(plugin_id,user_id,key,value) VALUES('social',1,'emoji_skin_tone','1f3fd') ON CONFLICT(plugin_id,user_id,key) DO UPDATE SET value=excluded.value").run();
    db.prepare("INSERT INTO social_comment_likes(comment_id,user_id) VALUES(?,1)").run(socialCommentId);
    db.prepare("INSERT INTO social_post_mentions(post_id,mentioned_user_id,token) VALUES(?,1,'@Default')").run(socialPostId);
    const zip = await backup.createPortableBackup({ preset: "full", profiles: [profile.id] });
    const exportedEntries = backup.readPortableZip(zip);
    const exportedManifest = JSON.parse(decoder.decode(exportedEntries.get("manifest.json")!));
    const profileSettingsSection = exportedManifest.sections.find((section: any) => section.id === "profile.settings");
    expect(profileSettingsSection.schemaVersion).toBe(24);
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.watch_show_comments).toBe("auto");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.watch_autoplay_on_load).toBe("1");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.keep_watched_in_feed).toBe("1");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.feed_day_dividers).toBe("1");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.scheduled_progress_placement).toBe("both");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.watch_comments_limit).toBe("500");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.channel_open_sync).toBe("recent");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.audio_track).toBe("original");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.video_title).toBe("original");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.ui_font).toBe("Noto Sans JP");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.surface_material).toBe("nacre");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.surface_tint).toBe("#3ea6ff");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.surface_tint_strength).toBe("27");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.seasonal_theme).toBe("halloween");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.seasonal_particles).toBe("topbar");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.seasonal_logo).toBe("0");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.seasonal_theme_hidden).toBe('["pride","rain"]');
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.seasonal_theme_schedule).toBe('{"christmas":null,"winter":{"from":"12-01","to":"02-29"}}');
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.player_hl).toBe("profile");
    expect(JSON.parse(decoder.decode(exportedEntries.get(profileSettingsSection.path)!)).settings.player_cc_lang).toBe("fr");
    const videoSection = exportedManifest.sections.find((section: { id: string }) => section.id === "library.referenced-videos");
    expect(videoSection.schemaVersion).toBe(2);
    expect(decoder.decode(exportedEntries.get(videoSection.path)!)).toContain('"uploader_title":"Uploader title"');
    const followedSection = exportedManifest.sections.find((section: any) => section.id === "profile.followed-playlists");
    expect(followedSection.schemaVersion).toBe(4);
    expect(decoder.decode(exportedEntries.get(followedSection.path)!)).toContain('"offline_policy":"keep"');
    expect(decoder.decode(exportedEntries.get(followedSection.path)!)).toContain('"download_quality":"720"');
    const playlistSection = exportedManifest.sections.find((section: any) => section.id === "profile.playlists");
    expect(playlistSection.schemaVersion).toBe(5);
    expect(decoder.decode(exportedEntries.get(playlistSection.path)!)).toContain('"videoSort":"added-oldest"');
    expect(decoder.decode(exportedEntries.get(playlistSection.path)!)).toContain('"downloadQuality":"1080"');
    const before = (db.prepare("SELECT count(*) n FROM history").get() as { n: number }).n;
    db.prepare("UPDATE channels SET manual_status='active' WHERE channel_id='UCportable'").run();
    db.prepare("UPDATE channels SET refresh_schedule_days=NULL, refresh_schedule_time=NULL WHERE channel_id='UCportable'").run();
    db.prepare("UPDATE channels SET external=1 WHERE channel_id='UCportable'").run();
    db.prepare("DELETE FROM user_channels WHERE user_id=1 AND channel_id='UCportable'").run();
    db.prepare("DELETE FROM user_followed_playlists WHERE user_id=1 AND playlist_id='PLportable'").run();
    setUserSetting(1, "player_screenshot_filename", "changed");
    setUserSetting(1, "enhance_frame_fps", "24");
    setUserSetting(1, "player_speed_options", "[]");
    setUserSetting(1, "watch_autoplay_on_load", "0");
    setUserSetting(1, "feed_sort", "published");
    setUserSetting(1, "keep_watched_in_feed", "0");
    setUserSetting(1, "feed_day_dividers", "0");
    setUserSetting(1, "scheduled_progress_placement", "scheduled");
    setUserSetting(1, "watch_comments_limit", "100");
    setUserSetting(1, "youtube_title_language", "profile");
    setUserSetting(1, "player_hl", "en");
    setUserSetting(1, "player_cc_lang", "en");
    setUserSetting(1, "video_card_actions", "hover");
    setUserSetting(1, "video_card_action_buttons", SETTING_DEFAULTS.video_card_action_buttons);
    setUserSetting(1, "video_card_swipe_devices", SETTING_DEFAULTS.video_card_swipe_devices);
    setUserSetting(1, "video_card_preview", "off");
    setUserSetting(1, "keyboard_shortcuts", SETTING_DEFAULTS.keyboard_shortcuts);
    setUserSetting(1, "dearrow_titles_enabled", "0");
    setUserSetting(1, "dearrow_thumbnails_enabled", "0");
    setUserSetting(1, "child_watching_monitor_enabled", "1");
    setUserSetting(1, "channel_posts_tab", "0");
    setUserSetting(1, "watch_show_comments", "disabled");
    setUserSetting(1, "channel_open_sync", "off");
    setUserSetting(1, "audio_track", "dubbed");
    setUserSetting(1, "video_title", "translated");
    setUserSetting(1, "ui_font", "");
    setUserSetting(1, "surface_material", "default");
    setUserSetting(1, "surface_tint", "");
    setUserSetting(1, "surface_tint_strength", "12");
    setUserSetting(1, "seasonal_theme", "off");
    setUserSetting(1, "seasonal_particles", "off");
    setUserSetting(1, "seasonal_logo", "1");
    setUserSetting(1, "seasonal_theme_hidden", "[]");
    setUserSetting(1, "seasonal_theme_schedule", "{}");
    db.prepare("DELETE FROM download_settings WHERE user_id=1 AND key IN ('compatible_format','download_live_archives','prefetch_next_playlist_video','download_schedule_enabled','download_schedule_days','download_schedule_start','download_schedule_end')").run();
    db.prepare("UPDATE download_settings SET value='0' WHERE user_id=1 AND key='enabled'").run();
    await setSetting("downloads_output_template", "changed/{id}");
    setSetting("profile_admin_only_areas", "[]");
    setSetting("timezone", "UTC");
    db.prepare("UPDATE videos SET uploader_title=NULL WHERE video_id='portable001'").run();
    db.prepare("DELETE FROM download_rules WHERE portable_uuid=?").run(ruleUuid);
    db.prepare("DELETE FROM user_playlists WHERE portable_uuid=?").run(playlistUuid);
    db.prepare("DELETE FROM social_posts WHERE id=?").run(socialPostId);
    db.prepare("DELETE FROM notification_preferences WHERE user_id=1").run();
    await plugins.setPluginSettings(1, "notifications", { provider: "off" });
    await setSetting("plugin_notifications_apprise_server_url", "");
    await setSetting("plugin_notifications_public_base_url", "");
    db.prepare("DELETE FROM notification_delivery WHERE user_id=1").run();
    db.prepare("DELETE FROM social_recent_emojis WHERE user_id=1").run();
    db.prepare("DELETE FROM plugin_state WHERE plugin_id='social' AND user_id=1 AND key='emoji_skin_tone'").run();
    const analyzed = await backup.analyzePortableBackup(1, zip);
    expect((db.prepare("SELECT count(*) n FROM history").get() as { n: number }).n).toBe(before);
    const mappings = { [profile.id]: { action: "merge" as const, targetProfileId: 1 } };
    const plan = await backup.planPortableRestore(1, analyzed.sessionId, { mappings, sections: analyzed.manifest.sections.map((section) => section.id), strategy: "merge" });
    await backup.commitPortableRestore(1, analyzed.sessionId, plan.planRevision);
    const again = await backup.analyzePortableBackup(1, zip);
    const planAgain = await backup.planPortableRestore(1, again.sessionId, { mappings, sections: again.manifest.sections.map((section) => section.id), strategy: "merge" });
    await backup.commitPortableRestore(1, again.sessionId, planAgain.planRevision);
    expect((db.prepare("SELECT count(*) n FROM history WHERE user_id=1 AND video_id='portable001' AND watched_at='2026-07-25 10:00:00'").get() as { n: number }).n).toBe(1);
    expect(db.prepare("SELECT uc.followed, c.external FROM user_channels uc JOIN channels c USING(channel_id) WHERE uc.user_id=1 AND uc.channel_id='UCportable'").get()).toEqual({ followed: 1, external: 0 });
    expect((db.prepare("SELECT manual_status FROM channels WHERE channel_id='UCportable'").get() as { manual_status: string }).manual_status).toBe("banned");
    expect(db.prepare("SELECT refresh_schedule_days, refresh_schedule_time FROM channels WHERE channel_id='UCportable'").get()).toEqual({ refresh_schedule_days: "[1,3]", refresh_schedule_time: '["08:02","18:02"]' });
    expect(getUserSetting(1, "player_screenshot_filename")).toBe("{title}_{timestamp_ms}");
    expect(getUserSetting(1, "enhance_frame_fps")).toBe("60");
    expect(getUserSetting(1, "player_speed_options")).toBe('["2.3","2.75"]');
    expect(getUserSetting(1, "watch_autoplay_on_load")).toBe("1");
    expect(getUserSetting(1, "feed_sort")).toBe("arrival");
    expect(getUserSetting(1, "keep_watched_in_feed")).toBe("1");
    expect(getUserSetting(1, "feed_day_dividers")).toBe("1");
    expect(getUserSetting(1, "scheduled_progress_placement")).toBe("both");
    expect(getUserSetting(1, "watch_comments_limit")).toBe("500");
    expect(getUserSetting(1, "youtube_title_language")).toBe("fr");
    expect(getUserSetting(1, "player_hl")).toBe("profile");
    expect(getUserSetting(1, "player_cc_lang")).toBe("fr");
    expect(db.prepare("SELECT title, uploader_title FROM videos WHERE video_id='portable001'").get()).toEqual({ title: "Titre traduit", uploader_title: "Uploader title" });
    expect(getUserSetting(1, "video_card_actions")).toBe("delay");
    expect(getUserSetting(1, "video_card_action_buttons")).toBe(videoCardActions.normalizeVideoCardActionConfig(cardActionButtons));
    expect(JSON.parse(getUserSetting(1, "video_card_action_buttons")!).actions[0]).toEqual({ id: "schedule", hidden: true });
    expect(getUserSetting(1, "video_card_swipe_devices")).toBe(videoCardActions.normalizeVideoCardSwipeConfig(cardSwipeDevices));
    expect(getUserSetting(1, "video_card_preview")).toBe("downloaded");
    expect(getUserSetting(1, "keyboard_shortcuts")).toBe(keyboardShortcuts);
    expect(getUserSetting(1, "dearrow_titles_enabled")).toBe("1");
    expect(getUserSetting(1, "dearrow_thumbnails_enabled")).toBe("1");
    expect(getUserSetting(1, "child_watching_monitor_enabled")).toBe("0");
    expect(getUserSetting(1, "channel_posts_tab")).toBe("1");
    expect(getUserSetting(1, "watch_show_comments")).toBe("auto");
    expect(getUserSetting(1, "channel_open_sync")).toBe("recent");
    expect(getUserSetting(1, "audio_track")).toBe("original");
    expect(getUserSetting(1, "video_title")).toBe("original");
    expect(getUserSetting(1, "ui_font")).toBe("Noto Sans JP");
    expect(getUserSetting(1, "surface_material")).toBe("nacre");
    expect(getUserSetting(1, "surface_tint")).toBe("#3ea6ff");
    expect(getUserSetting(1, "surface_tint_strength")).toBe("27");
    expect(getUserSetting(1, "seasonal_theme")).toBe("halloween");
    expect(getUserSetting(1, "seasonal_particles")).toBe("topbar");
    expect(getUserSetting(1, "seasonal_logo")).toBe("0");
    expect(getUserSetting(1, "seasonal_theme_hidden")).toBe('["pride","rain"]');
    expect(getUserSetting(1, "seasonal_theme_schedule")).toBe('{"christmas":null,"winter":{"from":"12-01","to":"02-29"}}');
    // The local auto-tag rule id has no portable identity, so only the
    // category-wide `tag_rule` default comes back.
    expect(db.prepare("SELECT kind,source_id,enabled FROM notification_preferences WHERE user_id=1 ORDER BY kind,source_id").all()).toEqual([
      { kind: "*", source_id: "", enabled: 1 },
      { kind: "channel_video", source_id: "UCportable", enabled: 1 },
      { kind: "playlist_video", source_id: "PLportable", enabled: 0 },
      { kind: "tag_rule", source_id: "", enabled: 1 },
    ]);
    const restoredDelivery = (await plugins.getPluginSettings(1, "notifications")).settings;
    expect(restoredDelivery.provider).toBe("apprise");
    expect(Object.keys(restoredDelivery)).toEqual(["provider"]);
    // Provider connection details are configured under Notifications and stay
    // instance-local; restoring the plugin only restores the provider choice.
    expect(getSetting("plugin_notifications_apprise_server_url")).toBe("");
    expect(getSetting("plugin_notifications_public_base_url")).toBe("");
    // Delivery targets embed bot tokens and must never travel in an archive.
    expect(db.prepare("SELECT count(*) n FROM notification_delivery WHERE user_id=1").get()).toEqual({ n: 0 });
    expect([...backup.readPortableZip(zip).values()].map((bytes) => decoder.decode(bytes)).join("\n")).not.toContain("secret-token");
    expect([...backup.readPortableZip(zip).values()].map((bytes) => decoder.decode(bytes)).join("\n")).not.toContain("apprise-secret");
    expect((db.prepare("SELECT value FROM download_settings WHERE user_id=1 AND key='compatible_format'").get() as { value: string }).value).toBe("1");
    expect((db.prepare("SELECT value FROM download_settings WHERE user_id=1 AND key='download_live_archives'").get() as { value: string }).value).toBe("1");
    expect((db.prepare("SELECT value FROM download_settings WHERE user_id=1 AND key='prefetch_next_playlist_video'").get() as { value: string }).value).toBe("1");
    expect(db.prepare("SELECT key,value FROM download_settings WHERE user_id=1 AND key IN ('download_schedule_days','download_schedule_enabled','download_schedule_end','download_schedule_start') ORDER BY key").all()).toEqual([
      { key: "download_schedule_days", value: "1,3,5" },
      { key: "download_schedule_enabled", value: "1" },
      { key: "download_schedule_end", value: "07:00" },
      { key: "download_schedule_start", value: "23:00" },
    ]);
    expect((db.prepare("SELECT value FROM download_settings WHERE user_id=1 AND key='enabled'").get() as { value: string }).value).toBe("1");
    expect(getSetting("downloads_output_template")).toBe("portable/{id}");
    expect((db.prepare("SELECT value FROM settings WHERE key='profile_admin_only_areas'").get() as { value: string }).value)
      .toBe("[]");
    expect(getSetting("timezone")).toBe("Europe/London");
    expect(db.prepare("SELECT name, include_keywords_json, exclude_keywords_json, min_duration_seconds, max_duration_seconds FROM download_rules WHERE portable_uuid=?").get(ruleUuid)).toEqual({ name: "Portable downloads", include_keywords_json: '["episode"]', exclude_keywords_json: '["trailer"]', min_duration_seconds: 300, max_duration_seconds: 1800 });
    expect((db.prepare("SELECT COUNT(*) AS n FROM download_rules WHERE portable_uuid=?").get(ruleUuid) as { n: number }).n).toBe(1);
    expect(db.prepare(`SELECT upv.added_at,upv.position FROM user_playlist_videos upv
      JOIN user_playlists up ON up.id=upv.playlist_id WHERE up.portable_uuid=? AND upv.video_id='portable001'`).get(playlistUuid))
      .toEqual({ added_at: "2024-02-03 04:05:06", position: 7 });
    expect(db.prepare("SELECT offline_policy,download_quality,video_sort FROM user_playlists WHERE portable_uuid=?").get(playlistUuid)).toEqual({ offline_policy: "keep", download_quality: "1080", video_sort: "added-oldest" });
    expect(db.prepare("SELECT offline_policy,download_quality FROM user_followed_playlists WHERE user_id=1 AND playlist_id='PLportable'").get()).toEqual({ offline_policy: "keep", download_quality: "720" });
    expect(db.prepare("SELECT body,video_id FROM social_posts WHERE id=?").get(socialPostId)).toEqual({ body: "Sprawdź @Default", video_id: "portable001" });
    expect((db.prepare("SELECT COUNT(*) AS n FROM social_comments WHERE id=?").get(socialCommentId) as { n: number }).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM social_reactions WHERE post_id=?").get(socialPostId) as { n: number }).n).toBe(2);
    expect((db.prepare("SELECT COUNT(*) AS n FROM social_comment_likes WHERE comment_id=?").get(socialCommentId) as { n: number }).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM social_post_mentions WHERE post_id=?").get(socialPostId) as { n: number }).n).toBe(1);
    expect((db.prepare("SELECT reaction_key FROM social_recent_emojis WHERE user_id=1 ORDER BY used_at DESC").all() as Array<{ reaction_key: string }>).map((row) => row.reaction_key)).toEqual(["👨‍👩‍👧‍👦", "🤯"]);
    expect((db.prepare("SELECT value FROM plugin_state WHERE plugin_id='social' AND user_id=1 AND key='emoji_skin_tone'").get() as { value: string }).value).toBe("1f3fd");
    db.prepare("UPDATE user_playlists SET download_quality='480',video_sort='title-asc' WHERE portable_uuid=?").run(playlistUuid);
    db.prepare("UPDATE user_followed_playlists SET download_quality='1440' WHERE user_id=1 AND playlist_id='PLportable'").run();
    const legacyPlaylistZip = await asLegacyPlaylistQualityArchive(zip);
    const legacyPlaylistAnalysis = await backup.analyzePortableBackup(1, legacyPlaylistZip);
    const legacyPlaylistPlan = await backup.planPortableRestore(1, legacyPlaylistAnalysis.sessionId, {
      mappings,
      sections: ["profile.playlists", "profile.followed-playlists"],
      strategy: "merge",
    });
    await backup.commitPortableRestore(1, legacyPlaylistAnalysis.sessionId, legacyPlaylistPlan.planRevision);
    expect(db.prepare("SELECT download_quality,video_sort FROM user_playlists WHERE portable_uuid=?").get(playlistUuid)).toEqual({ download_quality: "480", video_sort: "title-asc" });
    expect(db.prepare("SELECT download_quality FROM user_followed_playlists WHERE user_id=1 AND playlist_id='PLportable'").get()).toEqual({ download_quality: "1440" });
    const legacySettingsZip = await asLegacyProfileSettingsArchive(zip);
    setUserSetting(1, "ui_font", "Inter");
    setUserSetting(1, "surface_material", "onyx");
    setUserSetting(1, "surface_tint", "#ff0000");
    setUserSetting(1, "surface_tint_strength", "33");
    setUserSetting(1, "seasonal_theme", "valentines");
    setUserSetting(1, "seasonal_particles", "topbar");
    setUserSetting(1, "seasonal_logo", "0");
    setUserSetting(1, "seasonal_theme_hidden", '["rain"]');
    setUserSetting(1, "seasonal_theme_schedule", '{"space":null}');
    for (const strategy of ["merge", "replace"] as const) {
      const legacyAnalysis = await backup.analyzePortableBackup(1, legacySettingsZip);
      const legacyPlan = await backup.planPortableRestore(1, legacyAnalysis.sessionId, { mappings, sections: ["profile.settings"], strategy });
      await backup.commitPortableRestore(1, legacyAnalysis.sessionId, legacyPlan.planRevision);
      expect(getUserSetting(1, "ui_font")).toBe(strategy === "merge" ? "Inter" : SETTING_DEFAULTS.ui_font);
      expect(getUserSetting(1, "surface_material")).toBe(strategy === "merge" ? "onyx" : "default");
      expect(getUserSetting(1, "surface_tint")).toBe(strategy === "merge" ? "#ff0000" : "");
      expect(getUserSetting(1, "surface_tint_strength")).toBe(strategy === "merge" ? "33" : "12");
      expect(getUserSetting(1, "seasonal_theme")).toBe(strategy === "merge" ? "valentines" : SETTING_DEFAULTS.seasonal_theme);
      expect(getUserSetting(1, "seasonal_particles")).toBe(strategy === "merge" ? "topbar" : SETTING_DEFAULTS.seasonal_particles);
      expect(getUserSetting(1, "seasonal_logo")).toBe(strategy === "merge" ? "0" : SETTING_DEFAULTS.seasonal_logo);
      expect(getUserSetting(1, "seasonal_theme_hidden")).toBe(strategy === "merge" ? '["rain"]' : SETTING_DEFAULTS.seasonal_theme_hidden);
      expect(getUserSetting(1, "seasonal_theme_schedule")).toBe(strategy === "merge" ? '{"space":null}' : SETTING_DEFAULTS.seasonal_theme_schedule);
    }
    const restoredAvatar = (db.prepare("SELECT avatar FROM users WHERE id=1").get() as { avatar: string }).avatar;
    expect(restoredAvatar).toContain("1.webp:optimized-webp-v1:");
    expect(existsSync(resolve(avatarDir, "1.png"))).toBe(false);
    const restoredMetadata = await sharp(resolve(avatarDir, "1.webp")).metadata();
    expect({ format: restoredMetadata.format, width: restoredMetadata.width, height: restoredMetadata.height }).toEqual({ format: "webp", width: 256, height: 256 });
  });
});
}
