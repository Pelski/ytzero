import { describe, expect, test } from "bun:test";
import { AsyncDatabaseClient } from "./databaseClient";
import { applyDatabaseMigrations, DATABASE_MIGRATIONS } from "./databaseMigrations";

describe("cross-database schema migrations", () => {
  test("requires an implementation for SQLite and PostgreSQL", () => {
    for (const migration of DATABASE_MIGRATIONS) {
      expect(migration.sqlite.length).toBeGreaterThan(0);
      expect(migration.postgres.length).toBeGreaterThan(0);
    }
  });

  test("uses text-compatible timestamp defaults in PostgreSQL migrations", () => {
    for (const migration of DATABASE_MIGRATIONS) {
      for (const step of migration.postgres) {
        if (step.kind === "sql") expect(step.statement).not.toMatch(/TEXT\s+(?:NOT\s+NULL\s+)?DEFAULT\s+CURRENT_TIMESTAMP/i);
      }
    }
  });

  test("upgrades an old SQLite schema once", async () => {
    const database = new AsyncDatabaseClient("sqlite", ":memory:");
    await database.exec("CREATE TABLE users (id INTEGER PRIMARY KEY)");
    await database.exec("CREATE TABLE user_channels (user_id INTEGER, channel_id TEXT)");
    await database.exec("CREATE TABLE user_videos (user_id INTEGER, video_id TEXT)");
    await database.exec("CREATE TABLE user_playlist_videos (playlist_id INTEGER, video_id TEXT, added_at TEXT)");
    await database.exec("CREATE TABLE user_playlists (id INTEGER PRIMARY KEY)");
    await database.exec("CREATE TABLE user_followed_playlists (user_id INTEGER, playlist_id TEXT, PRIMARY KEY (user_id, playlist_id))");
    await database.exec("CREATE TABLE videos (video_id TEXT PRIMARY KEY, channel_id TEXT, published_at TEXT, live_status TEXT)");
    await database.exec("CREATE TABLE downloads (video_id TEXT PRIMARY KEY)");
    await database.exec("CREATE TABLE download_rules (id INTEGER PRIMARY KEY)");
    await database.exec("CREATE TABLE video_tags (video_id TEXT, tag_id INTEGER)");
    await database.exec("CREATE TABLE channel_tags (channel_id TEXT, tag_id INTEGER)");
    await database.exec("INSERT INTO user_playlist_videos VALUES (1, 'later', '2026-01-02'), (1, 'earlier', '2026-01-01')");

    const latestVersion = DATABASE_MIGRATIONS.at(-1)!.version;
    expect(await applyDatabaseMigrations(database)).toBe(latestVersion);
    expect(await applyDatabaseMigrations(database)).toBe(latestVersion);
    expect((await database.prepare("PRAGMA table_info(auth_sessions)").all() as Array<{ name: string }>).some((column) => column.name === "permission_group_uuid")).toBe(true);

    const columns = await database.prepare('PRAGMA table_info("user_channels")').all<{ name: string }>();
    expect(columns.some((column) => column.name === "shorts_feed_visibility")).toBe(true);
    const videoColumns = await database.prepare('PRAGMA table_info("user_videos")').all<{ name: string }>();
    expect(videoColumns.some((column) => column.name === "playback_context_json")).toBe(true);
    const catalogColumns = await database.prepare('PRAGMA table_info("videos")').all<{ name: string }>();
    expect(catalogColumns.some((column) => column.name === "is_unavailable")).toBe(true);
    expect(catalogColumns.some((column) => column.name === "availability_checked_at")).toBe(true);
    expect(catalogColumns.some((column) => column.name === "short_check_attempts")).toBe(true);
    expect(catalogColumns.some((column) => column.name === "short_check_attempted_at")).toBe(true);
    expect(catalogColumns.some((column) => column.name === "short_check_next_attempt_at")).toBe(true);
    expect(catalogColumns.some((column) => column.name === "embeddable")).toBe(true);
    expect(catalogColumns.some((column) => column.name === "uploader_title")).toBe(true);
    const downloadColumns = await database.prepare('PRAGMA table_info("downloads")').all<{ name: string }>();
    expect(downloadColumns.some((column) => column.name === "progress_percent")).toBe(true);
    expect(downloadColumns.some((column) => column.name === "progress_total_bytes")).toBe(true);
    expect(downloadColumns.some((column) => column.name === "progress_speed")).toBe(true);
    expect(downloadColumns.some((column) => column.name === "worker_id")).toBe(true);
    expect(downloadColumns.some((column) => column.name === "worker_heartbeat_at_ms")).toBe(true);
    expect(downloadColumns.some((column) => column.name === "requested_quality")).toBe(true);
    const ruleColumns = await database.prepare('PRAGMA table_info("download_rules")').all<{ name: string }>();
    expect(ruleColumns.some((column) => column.name === "max_duration_seconds")).toBe(true);
    const playlistColumns = await database.prepare('PRAGMA table_info("user_playlists")').all<{ name: string }>();
    expect(playlistColumns.some((column) => column.name === "offline_policy")).toBe(true);
    expect(playlistColumns.some((column) => column.name === "download_quality")).toBe(true);
    expect(playlistColumns.some((column) => column.name === "video_sort")).toBe(true);
    const followedPlaylistColumns = await database.prepare('PRAGMA table_info("user_followed_playlists")').all<{ name: string }>();
    expect(followedPlaylistColumns.some((column) => column.name === "video_sort")).toBe(true);
    await database.prepare("INSERT INTO user_followed_playlists(user_id,playlist_id) VALUES(1,'legacy')").run();
    expect(await database.prepare("SELECT video_sort FROM user_followed_playlists WHERE playlist_id='legacy'").get<{ video_sort: string }>()).toEqual({ video_sort: "oldest" });
    await database.prepare("UPDATE user_followed_playlists SET video_sort='newest' WHERE playlist_id='legacy'").run();
    await applyDatabaseMigrations(database);
    expect(await database.prepare("SELECT video_sort FROM user_followed_playlists WHERE playlist_id='legacy'").get<{ video_sort: string }>()).toEqual({ video_sort: "newest" });
    expect(followedPlaylistColumns.some((column) => column.name === "offline_policy")).toBe(true);
    expect(followedPlaylistColumns.some((column) => column.name === "download_quality")).toBe(true);
    expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='user_playlist_download_protections'").get<{ count: number }>())
      .toEqual({ count: 1 });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='followed_playlist_download_protections'").get<{ count: number }>())
      .toEqual({ count: 1 });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='user_feed_configs'").get<{ count: number }>())
      .toEqual({ count: 1 });
    expect(await database.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='index' AND name='idx_videos_shorts_retry'").get<{ present: number }>())
      .toEqual({ present: 1 });
    expect(await database.prepare("SELECT video_id, position FROM user_playlist_videos ORDER BY position").all())
      .toEqual([{ video_id: "earlier", position: 0 }, { video_id: "later", position: 1 }]);
    expect(await database.prepare("SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 2").get<{ count: number }>())
      .toEqual({ count: 1 });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='tube_archivist_items'").get<{ count: number }>())
      .toEqual({ count: 1 });
    const tubeArchivistOutboxColumns = await database.prepare('PRAGMA table_info("tube_archivist_watch_outbox")').all<{ name: string }>();
    expect(tubeArchivistOutboxColumns.some((column) => column.name === "is_watched")).toBe(true);
    expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='tube_archivist_imported_watched'").get<{ count: number }>())
      .toEqual({ count: 1 });
    for (const table of ["permission_groups", "permission_group_permissions", "profile_permission_groups", "profile_permission_overrides", "permission_policy"]) {
      expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name=?").get<{ count: number }>(table))
        .toEqual({ count: 1 });
    }
    for (const table of ["auth_flows", "child_lock_sessions", "playback_activity", "child_pin_failures", "app_events", "cluster_instances"]) {
      expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name=?").get<{ count: number }>(table))
        .toEqual({ count: 1 });
    }
    for (const table of ["public_share_policy", "public_shares"]) {
      expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name=?").get<{ count: number }>(table))
        .toEqual({ count: 1 });
    }
    expect(await database.prepare("SELECT enabled FROM public_share_policy WHERE singleton=1").get<{ enabled: number }>()).toEqual({ enabled: 0 });
    for (const table of ["local_channels", "local_videos"]) {
      expect(await database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name=?").get<{ count: number }>(table))
        .toEqual({ count: 1 });
    }
    const permissionGroupColumns = await database.prepare('PRAGMA table_info("permission_groups")').all<{ name: string }>();
    expect(permissionGroupColumns.some((column) => column.name === "sort_order")).toBe(true);
    await database.close();
  });

  test("repairs cluster download columns when an earlier migration 105 was already recorded", async () => {
    const database = new AsyncDatabaseClient("sqlite", ":memory:");
    await database.exec("CREATE TABLE users (id INTEGER PRIMARY KEY)");
    await database.exec("CREATE TABLE downloads (video_id TEXT PRIMARY KEY)");
    await database.exec("CREATE TABLE videos (video_id TEXT PRIMARY KEY, channel_id TEXT, published_at TEXT, live_status TEXT, is_private INTEGER NOT NULL DEFAULT 0, is_unavailable INTEGER NOT NULL DEFAULT 0)");
    await database.exec("CREATE TABLE user_playlists (id INTEGER PRIMARY KEY)");
    await database.exec("CREATE TABLE user_followed_playlists (user_id INTEGER, playlist_id TEXT, PRIMARY KEY (user_id, playlist_id))");
    await database.exec("CREATE TABLE tube_archivist_watch_outbox (video_id TEXT PRIMARY KEY)");
    await database.exec("CREATE TABLE download_rules (id INTEGER PRIMARY KEY)");
    await database.exec("CREATE TABLE video_tags (video_id TEXT, tag_id INTEGER)");
    await database.exec("CREATE TABLE channel_tags (channel_id TEXT, tag_id INTEGER)");
    await database.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)");
    for (const migration of DATABASE_MIGRATIONS.filter((item) => item.version < 108)) {
      await database.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
        .run(migration.version, migration.name, "2026-09-03T00:00:00.000Z");
    }

    expect(await applyDatabaseMigrations(database)).toBe(DATABASE_MIGRATIONS.at(-1)!.version);
    const columns = await database.prepare('PRAGMA table_info("downloads")').all<{ name: string }>();
    for (const name of ["progress_percent", "progress_total_bytes", "progress_speed", "worker_id", "worker_heartbeat_at_ms"]) {
      expect(columns.some((column) => column.name === name)).toBe(true);
    }
    await database.close();
  });
});
