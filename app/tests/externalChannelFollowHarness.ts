import { strict as assert } from "node:assert";

const { api } = await import("../src/routes");
const { setSetting } = await import("../src/db");
const { database } = await import("../src/database");
const { importExternalVideoInfo } = await import("../src/externalVideoInfoImport");
const { followedChannelStatusCounts } = await import("../src/refresher");

await setSetting("profile_admin_only_areas", JSON.stringify({ version: 3, adminOnlyAreas: [] }));

const channelId = "UC_external_visit_test";
const videoId = "externalvid1";
const followedChannelId = "UC_already_followed_test";
await database.prepare("INSERT INTO channels(channel_id, title, url) VALUES(?, 'Followed', 'https://youtube.com/channel/x')").run(followedChannelId);
await database.prepare("INSERT INTO user_channels(user_id, channel_id, followed) VALUES(1, ?, 1)").run(followedChannelId);

const feedXml = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
<title>External channel</title><entry><yt:videoId>relatedvid01</yt:videoId><title>Related upload</title><published>2026-01-01T00:00:00+00:00</published>
<media:group><media:description>d</media:description></media:group></entry></feed>`;
globalThis.fetch = (async (input: RequestInfo | URL) => String(input).includes("feeds/videos.xml")
  ? new Response(feedXml, { status: 200 })
  : new Response("limited", { status: 429 })) as unknown as typeof fetch;

const request = (path: string, method = "GET", body?: unknown) => api.request(`http://localhost${path}`, {
  method,
  headers: { Cookie: "ytzero_profile=1", "Content-Type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const subscription = async () => database.prepare("SELECT followed FROM user_channels WHERE user_id=1 AND channel_id=?").get(channelId) as Promise<{ followed: number } | null>;
const channelView = async () => (await (await request(`/channels/${channelId}`)).json() as any).channel;
const followedCount = async () => (await followedChannelStatusCounts()).active;

const before = await followedCount();
assert.equal(before, 1);

// Opening an external video imports its channel metadata without subscribing.
await importExternalVideoInfo({
  videoId, title: "External", uploaderTitle: "External", channelId, channelTitle: "External channel", description: "",
  thumbnail: "", viewCount: null, publishedAt: null, duration: "PT10M", liveStatus: "none", embeddable: true,
}, 1);
assert.equal(await followedCount(), before);
assert.equal(await subscription(), null);

// The channel page then runs its automatic recent sync.
const sync = await request(`/channels/${channelId}/sync`, "POST", { mode: "recent", automatic: true });
assert.equal(sync.status, 202);
for (let attempt = 0; attempt < 200; attempt++) {
  const status = await (await request("/channels/sync")).json() as any;
  if (status.job?.status !== "running") break;
  await Bun.sleep(10);
}
assert.equal(await followedCount(), before);
assert.equal(await subscription(), null);
assert.equal((await channelView()).followed, 0);

// Per-channel preferences on an unfollowed channel must not subscribe either.
assert.equal((await request(`/channels/${channelId}/speed`, "PUT", { speed: "1.5" })).status, 200);
assert.equal((await request(`/channels/${channelId}/captions`, "PUT", { mode: "off" })).status, 200);
assert.equal((await request(`/channels/${channelId}/members-only-feed`, "PUT", { visibility: "hidden" })).status, 200);
assert.equal((await request(`/channels/${channelId}/shorts-feed`, "PUT", { visibility: "show" })).status, 200);
assert.equal(await followedCount(), before);
assert.deepEqual(await subscription(), { followed: 0 });
const preferences = await channelView();
assert.equal(preferences.followed, 0);
assert.equal(preferences.playback_speed, "1.5");
assert.equal(preferences.caption_mode, "off");
assert.equal(preferences.members_only_visibility, "hidden");
assert.equal(preferences.shorts_feed_visibility, "show");

// An explicit follow still works and keeps the saved preferences.
assert.equal((await request(`/channels/${channelId}/follow`, "PUT", { followed: true })).status, 200);
assert.equal(await followedCount(), before + 1);
const followed = await channelView();
assert.equal(followed.followed, 1);
assert.equal(followed.external, 0);
assert.equal(followed.playback_speed, "1.5");

// Preferences changed on an already-followed channel keep it followed.
assert.equal((await request(`/channels/${channelId}/speed`, "PUT", { speed: null })).status, 200);
assert.equal((await channelView()).followed, 1);

console.log("RESULT external channel follow");
process.exit(0);
