const { db } = await import("../src/db");
const { restoreDownloadRules, automaticDownloadCandidates, createDownloadRule, listDownloadRules, migrateLegacyDownloadAutomation, previewDownloadRule, updateDownloadRule } = await import("../src/downloadRules");

db.prepare("INSERT INTO channels(channel_id,title,url) VALUES(?,?,?)").run("UC-rule", "Rule Channel", "");
db.prepare("INSERT INTO channels(channel_id,title,url) VALUES(?,?,?)").run("UC-other", "Other Channel", "");
const insertVideo = db.prepare("INSERT INTO videos(video_id,channel_id,title,description,thumbnail,published_at,created_at,is_short,members_only) VALUES(?,?,?,?,?,datetime('now'),datetime('now','-1 day'),?,?)");
insertVideo.run("rule-main", "UC-rule", "Gameplay episode", "clean", "", 0, 0);
insertVideo.run("rule-trailer", "UC-rule", "Gameplay trailer", "clean", "", 0, 0);
insertVideo.run("rule-short", "UC-rule", "Gameplay short", "clean", "", 1, 0);
insertVideo.run("rule-pending", "UC-rule", "Gameplay pending classification", "clean", "", null, 0);
insertVideo.run("rule-members", "UC-rule", "Gameplay bonus", "clean", "", 0, 1);
insertVideo.run("rule-other", "UC-other", "Gameplay episode", "clean", "", 0, 0);
insertVideo.run("rule-watched", "UC-rule", "Gameplay watched", "clean", "", 0, 0);
insertVideo.run("rule-archived", "UC-rule", "Gameplay archived", "clean", "", 0, 0);
insertVideo.run("rule-imported", "UC-rule", "Gameplay imported", "clean", "", 0, 0);
insertVideo.run("rule-old-upload-newly-discovered", "UC-rule", "Future-scope back catalog", "clean", "", 0, 0);
insertVideo.run("rule-before-subscription", "UC-rule", "Future-scope before subscription", "clean", "", 0, 0);
insertVideo.run("rule-new-upload", "UC-rule", "Future-scope fresh upload", "clean", "", 0, 0);
insertVideo.run("rule-live-archive", "UC-rule", "Gameplay live archive", "clean", "", 0, 0);
db.prepare("UPDATE videos SET live_status='was_live' WHERE video_id='rule-live-archive'").run();
db.prepare("UPDATE videos SET published_at=datetime('now','-30 days'), created_at=datetime('now') WHERE video_id='rule-old-upload-newly-discovered'").run();
db.prepare("UPDATE videos SET published_at=datetime('now','-90 minutes'), created_at=datetime('now') WHERE video_id='rule-before-subscription'").run();
db.prepare("UPDATE videos SET published_at=datetime('now','-30 minutes'), created_at=datetime('now') WHERE video_id='rule-new-upload'").run();
db.prepare("UPDATE videos SET external=1 WHERE video_id='rule-imported'").run();
db.prepare("INSERT INTO user_videos(user_id,video_id,status,watched) VALUES(1,'rule-watched','inbox',1)").run();
db.prepare("INSERT INTO user_videos(user_id,video_id,status) VALUES(1,'rule-archived','archived')").run();
db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(1,'UC-rule',1)").run();
db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(1,'UC-other',1)").run();
db.prepare("UPDATE user_channels SET added_at=datetime('now','-1 hour') WHERE user_id=1 AND channel_id='UC-rule'").run();

db.prepare("INSERT INTO channels(channel_id,title,url) VALUES(?,?,?)").run("UC-dur", "Duration Channel", "");
for (const [id, duration] of [["dur-short", "4:59"], ["dur-five", "5:00"], ["dur-mid", "20:00"], ["dur-limit", "30:00"], ["dur-long", "30:01"], ["dur-hours", "1:00:00"], ["dur-unknown", null]] as const) {
  db.prepare("INSERT INTO videos(video_id,channel_id,title,description,thumbnail,published_at,created_at,is_short,members_only,duration) VALUES(?,?,?,?,?,datetime('now'),datetime('now','-1 day'),0,0,?)").run(id, "UC-dur", "Durtest " + id, "", "", duration);
}

const input = {
  name: "Gameplay, no trailers",
  enabled: true,
  source_mode: "selected" as const,
  channel_ids: ["UC-rule"],
  playlist_ids: [],
  include_keywords: ["gameplay"],
  exclude_keywords: ["trailer"],
  keyword_mode: "any" as const,
  match_field: "title" as const,
  include_shorts: false,
  include_members_only: false,
  min_duration_seconds: 0, max_duration_seconds: 0,
  backfill_mode: "all" as const,
  lookback_hours: 48,
};

const durationRule = { ...input, channel_ids: ["UC-dur"], include_keywords: [], exclude_keywords: [] };
const durationIds = async (bounds: { min_duration_seconds?: number; max_duration_seconds?: number }) =>
  (await previewDownloadRule(1, { ...durationRule, ...bounds })).sample.map((video: { video_id: string }) => video.video_id).sort();
const durationResults = {
  noLimit: await durationIds({}),
  max: await durationIds({ max_duration_seconds: 1800 }),
  combined: await durationIds({ min_duration_seconds: 300, max_duration_seconds: 1800 }),
};
const messageOf = async (run: () => Promise<unknown>) => { try { await run(); return ""; } catch (error) { return error instanceof Error ? error.message : String(error); } };
const invalidDurationRange = await messageOf(() => createDownloadRule(1, { ...durationRule, name: "Bad range", min_duration_seconds: 600, max_duration_seconds: 300 }));
const preview = await previewDownloadRule(1, input);
const futurePreview = await previewDownloadRule(1, {
  ...input,
  source_mode: "subscriptions",
  channel_ids: [],
  include_keywords: ["future-scope"],
  backfill_mode: "future",
  created_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString().slice(0, 19).replace("T", " "),
} as typeof input & { created_at: string });
const futureSelectedPreview = await previewDownloadRule(1, {
  ...input,
  include_keywords: ["future-scope"],
  backfill_mode: "future",
  created_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString().slice(0, 19).replace("T", " "),
} as typeof input & { created_at: string });
const created = await createDownloadRule(1, input);
const candidates = await automaticDownloadCandidates();
const pendingExcludedFromPreview = !preview.sample.some((video: { video_id: string }) => video.video_id === "rule-pending");
const updated = await updateDownloadRule(1, created.id, { include_members_only: true });
const updatedPreview = await previewDownloadRule(1, updated!);
await updateDownloadRule(1, created.id, { include_shorts: true });
const candidatesWithoutShorts = await automaticDownloadCandidates();
db.prepare("INSERT INTO download_settings(user_id,key,value) VALUES(1,'download_shorts','1') ON CONFLICT(user_id,key) DO UPDATE SET value='1'").run();
const candidatesWithShorts = await automaticDownloadCandidates();
db.prepare("INSERT INTO download_settings(user_id,key,value) VALUES(1,'download_live_archives','1') ON CONFLICT(user_id,key) DO UPDATE SET value='1'").run();
const liveArchivePreview = await previewDownloadRule(1, input);
const candidatesWithLiveArchives = await automaticDownloadCandidates();
const rules = await listDownloadRules(1);
let invalidRuleError = "";
try { await createDownloadRule(1, { name: "Invalid", source_mode: "selected" }); }
catch (error) { invalidRuleError = error instanceof Error ? error.message : String(error); }
const withMax = await updateDownloadRule(1, created.id, { max_duration_seconds: 1800 });
// A backup written before the maximum existed has no such field: restoring it must clear the limit.
const { max_duration_seconds: _omitted, ...legacyBackupRule } = withMax!;
await restoreDownloadRules(1, [legacyBackupRule]);
const maxAfterLegacyRestore = (await listDownloadRules(1))[0].max_duration_seconds;
await restoreDownloadRules(1, [{ ...legacyBackupRule, max_duration_seconds: 1800 }]);
const maxAfterCurrentRestore = (await listDownloadRules(1))[0].max_duration_seconds;
await updateDownloadRule(1, created.id, { max_duration_seconds: 0 });
const subscriptionExceptions = await previewDownloadRule(1, { ...input, source_mode: "subscriptions", channel_ids: ["UC-rule"] });
db.prepare("DELETE FROM download_rules").run();
db.prepare("UPDATE channels SET auto_download_min_duration_override=300 WHERE channel_id='UC-rule'").run();
db.prepare("UPDATE channels SET auto_download_min_duration_override=0 WHERE channel_id='UC-other'").run();
db.prepare("INSERT INTO download_settings(user_id,key,value) VALUES(1,'download_feed','1'),(1,'feed_max_age_hours','72') ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value").run();
await migrateLegacyDownloadAutomation();
const legacyRules = await listDownloadRules(1);

console.log("RESULT " + JSON.stringify({ maxAfterLegacyRestore, maxAfterCurrentRestore, durationResults, invalidDurationRange, preview, pendingExcludedFromPreview, futurePreview, futureSelectedPreview, created, candidates, candidatesWithoutShorts, candidatesWithShorts, liveArchivePreview, candidatesWithLiveArchives, updatedPreview, rules, invalidRuleError, subscriptionExceptions, legacyRules }));
db.close();
