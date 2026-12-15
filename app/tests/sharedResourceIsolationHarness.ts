const { api } = await import("../src/routes");
const { db, setUserSetting, setSetting } = await import("../src/db");

const CHANNEL_ID = `UC${"a".repeat(22)}`;
const HANDLE_ID = `UC${"b".repeat(22)}`;
const calls: Array<{ url: string; redirect?: string }> = [];
let youtubeResponder: (url: string) => Response = () => new Response("not found", { status: 404 });
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  calls.push({ url, redirect: init?.redirect });
  return youtubeResponder(url);
}) as typeof fetch;

const page = (id: string) => new Response(`<html><head><link rel="canonical" href="https://www.youtube.com/channel/${id}"><meta property="og:title" content="Stub ${id.slice(2, 4)}"></head></html>`, { status: 200 });

function user(name: string, isChild = 0): number {
  return (db.prepare("INSERT INTO users(name, avatar_color, sort_order, portable_uuid, is_child) VALUES(?, '#7c5cff', 5, ?, ?) RETURNING id")
    .get(name, crypto.randomUUID(), isChild) as { id: number }).id;
}
const owner = user("Owner");
const other = user("Other");
const child = user("Child", 1);

async function request(profileId: number, path: string, method = "GET", body?: unknown) {
  return api.request(`http://localhost${path}`, {
    method,
    headers: { Cookie: `ytzero_profile=${profileId}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// ---- tag unassignment ----
db.prepare("INSERT INTO channels(channel_id,title,url) VALUES('UC-shared','Shared','')").run();
db.prepare("INSERT INTO videos(video_id,channel_id,title,published_at) VALUES('tagvideo001','UC-shared','Tagged','2026-01-01')").run();
const tag = db.prepare("INSERT INTO tags(user_id,name,color) VALUES(?,?,?) RETURNING id").get(owner, "private", "#fff") as { id: number };
db.prepare("INSERT INTO video_tags(video_id,tag_id,source) VALUES('tagvideo001',?,'manual')").run(tag.id);
db.prepare("INSERT INTO channel_tags(channel_id,tag_id) VALUES('UC-shared',?)").run(tag.id);
const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE tag_id=?`).get(tag.id) as { n: number }).n;
const foreignVideoDelete = await request(other, `/videos/tagvideo001/tags/${tag.id}`, "DELETE");
const foreignChannelDelete = await request(other, `/channels/UC-shared/tags/${tag.id}`, "DELETE");
const afterForeign = { video: count("video_tags"), channel: count("channel_tags") };
const ownVideoDelete = await request(owner, `/videos/tagvideo001/tags/${tag.id}`, "DELETE");
const ownChannelDelete = await request(owner, `/channels/UC-shared/tags/${tag.id}`, "DELETE");
const afterOwn = { video: count("video_tags"), channel: count("channel_tags") };

// ---- shared channel state ----
const strangerRename = await request(other, "/channels/UC-shared/name", "PUT", { custom_title: "Hijacked" });
const strangerStatus = await request(other, "/channels/UC-shared/status", "PUT", { status: "paused" });
const strangerMinDuration = await request(other, "/channels/UC-shared/download-min-duration", "PUT", { seconds: 60 });
const strangerSchedule = await request(other, "/channels/UC-shared/refresh-schedule", "PUT", { mode: "adaptive" });
const customTitleAfterStranger = (db.prepare("SELECT custom_title FROM channels WHERE channel_id='UC-shared'").get() as any).custom_title;
db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(?,'UC-shared',1)").run(other);
const followerRename = await request(other, "/channels/UC-shared/name", "PUT", { custom_title: "Mine" });
const adminRename = await request(1, "/channels/UC-shared/name", "PUT", { custom_title: "Admin" });

// ---- channel resolution SSRF ----
calls.length = 0;
const loopback = await request(owner, "/channels", "POST", { url: "http://127.0.0.1:1/x" });
const foreignHttps = await request(owner, "/channels", "POST", { url: "https://evil.example/channel/x" });
const lookalike = await request(owner, "/channels", "POST", { url: "https://www.youtube.com.evil.example/@x" });
youtubeResponder = (url) => url.startsWith("https://www.youtube.com/")
  ? new Response(null, { status: 302, headers: { location: "http://127.0.0.1:1/steal" } })
  : new Response("x");
const redirected = await request(owner, "/channels", "POST", { url: "https://www.youtube.com/@redirector" });
const redirectedHosts = calls.map((entry) => new URL(entry.url).host);
const redirectModes = calls.map((entry) => entry.redirect);

calls.length = 0;
youtubeResponder = (url) => url.includes("@handle") ? page(HANDLE_ID) : page(CHANNEL_ID);
const byId = await request(owner, "/channels", "POST", { url: CHANNEL_ID });
const byIdBody = await byId.json() as any;
const byHandle = await request(owner, "/channels", "POST", { url: "@handle" });
const byHandleBody = await byHandle.json() as any;
const byUrl = await request(owner, "/channels", "POST", { url: "https://m.youtube.com/channel/" + CHANNEL_ID });
const followMissing = await request(owner, `/channels/${`UC${"c".repeat(22)}`}/follow`, "PUT", { followed: true });
await new Promise((resolve) => setTimeout(resolve, 50));

// ---- webhook targets ----
await setSetting("plugin_notifications_provider", "webhook");
db.prepare("UPDATE plugins SET enabled=1 WHERE id='notifications'").run();
await (await import("../src/plugins")).reloadPluginEnabledCache();
calls.length = 0;
const badScheme = await request(owner, "/notification-preferences/delivery", "PUT", { enabled: true, targets: "file:///etc/passwd" });
const badMixed = await request(owner, "/notification-preferences/delivery", "PUT", { targets: "http://127.0.0.1:9/ok\nftp://x/y" });
const childSave = await request(child, "/notification-preferences/delivery", "PUT", { enabled: true, targets: "http://127.0.0.1:9/hook" });
const childTest = await request(child, "/notification-preferences/delivery/test", "POST");
const goodSave = await request(owner, "/notification-preferences/delivery", "PUT", { enabled: true, targets: "http://127.0.0.1:9/hook" });
const webhookCalls = () => calls.filter((entry) => entry.url.includes("127.0.0.1:9"));
const callsBeforeTest = webhookCalls().length;
youtubeResponder = () => new Response("INTERNAL-SECRET-BODY", { status: 500 });
const failingTest = await request(owner, "/notification-preferences/delivery/test", "POST");
const failingBody = await failingTest.json() as any;
youtubeResponder = () => new Response("INTERNAL-SECRET-BODY", { status: 302, headers: { location: "http://127.0.0.1:1/x" } });
const redirectTest = await request(owner, "/notification-preferences/delivery/test", "POST");
const redirectBody = await redirectTest.json() as any;
const redirectModeUsed = webhookCalls().map((entry) => entry.redirect);
// A stored non-http target must be refused at send time as well.
db.prepare("UPDATE notification_delivery SET targets='file:///etc/passwd' WHERE user_id=?").run(owner);
const storedBadTest = await request(owner, "/notification-preferences/delivery/test", "POST");
const storedBadCalls = webhookCalls().length;

// ---- local-only child playlist reads ----
await setUserSetting(child, "child_local_only", "1");
calls.length = 0;
youtubeResponder = () => new Response("<html></html>");
const ytPlaylist = await request(child, "/playlists/PLremote/videos");
const channelPlaylist = await request(child, "/channel-playlists/PLremote");
const channelPlaylistVideos = await request(child, "/channel-playlists/PLremote/videos");
const localOnlyFetches = calls.length;

// ---- all_sources ----
db.prepare("INSERT INTO channels(channel_id,title,url) VALUES('UC-private','Private','')").run();
db.prepare("INSERT INTO videos(video_id,channel_id,title,published_at) VALUES('foreignvid1','UC-private','Foreign only','2026-01-01')").run();
db.prepare("INSERT INTO videos(video_id,channel_id,title,published_at) VALUES('likedvid001','UC-private','Liked here','2026-01-01')").run();
db.prepare("INSERT INTO user_videos(user_id,video_id,liked) VALUES(?,'likedvid001',1)").run(other);
const allSources = await (await request(other, "/feed?all_sources=1&status=all&show_all=true")).json() as any;
const allSourceIds = allSources.videos.map((video: any) => video.video_id);

console.log("RESULT " + JSON.stringify({
  foreignVideoDelete: foreignVideoDelete.status, foreignChannelDelete: foreignChannelDelete.status, afterForeign,
  ownVideoDelete: ownVideoDelete.status, ownChannelDelete: ownChannelDelete.status, afterOwn,
  strangerStatuses: [strangerRename.status, strangerStatus.status, strangerMinDuration.status, strangerSchedule.status],
  customTitleAfterStranger, followerRename: followerRename.status, adminRename: adminRename.status,
  loopback: loopback.status, foreignHttps: foreignHttps.status, lookalike: lookalike.status, redirected: redirected.status,
  redirectedHosts, redirectModes,
  byId: byId.status, byIdChannel: byIdBody.channel_id, byHandle: byHandle.status, byHandleChannel: byHandleBody.channel_id, byUrl: byUrl.status,
  followMissing: followMissing.status,
  badScheme: badScheme.status, badMixed: badMixed.status, childSave: childSave.status, childTest: childTest.status, goodSave: goodSave.status,
  callsBeforeTest,
  failingStatus: failingTest.status, failingError: failingBody.error, redirectStatus: redirectTest.status, redirectError: redirectBody.error,
  redirectModeUsed,
  storedBadStatus: storedBadTest.status, storedBadCalls,
  localOnly: [ytPlaylist.status, channelPlaylist.status, channelPlaylistVideos.status], localOnlyFetches,
  allSourceIds,
}));
globalThis.fetch = realFetch;
process.exit(0);
