const { db } = await import("../src/db");

type Mode = "page-refused" | "rss-rate-limited";
let mode: Mode = "page-refused";
const requests = { rss: 0, page: 0 };
const feed = (videoId: string) => `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom"><title>Feed</title>
  <entry><yt:videoId>${videoId}</yt:videoId><title>New upload</title><published>2026-01-01T00:00:00+00:00</published></entry></feed>`;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (url.includes("/feeds/videos.xml")) {
    requests.rss++;
    if (mode === "rss-rate-limited") return new Response("limited", { status: 429 });
    const channelId = new URL(url).searchParams.get("channel_id")!;
    return new Response(feed(`vid-${channelId}`), { status: 200 });
  }
  requests.page++;
  return new Response("limited", { status: 429 });
}) as typeof fetch;

const { refreshAll } = await import("../src/refresher");
const { youtubeRefusalGate } = await import("../src/youtubeRateLimit");
const { runAsBackgroundYouTubeTraffic } = await import("../src/youtubeTraffic");

const follow = (channelId: string) => {
  db.prepare("INSERT INTO channels(channel_id,title,url) VALUES(?, ?, ?)").run(channelId, channelId, `https://www.youtube.com/channel/${channelId}`);
  db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(1, ?, 1)").run(channelId);
};
const state = (channelIds: string[]) => channelIds.map((channelId) => ({
  channelId,
  ...(db.prepare("SELECT feed_refresh_failures AS failures, feed_refresh_attempted_at AS attempted FROM channels WHERE channel_id=?").get(channelId) as { failures: number; attempted: string | null }),
  stored: Boolean(db.prepare("SELECT 1 FROM videos WHERE video_id=?").get(`vid-${channelId}`)),
}));

// 1. The address is under a refusal pause. RSS keeps flowing for every channel
// of the batch and none of them is penalised for the paused page requests.
follow("UCpaused_one");
follow("UCpaused_two");
youtubeRefusalGate.refused(new Error("LOGIN_REQUIRED: Sign in to confirm you're not a bot"));
const paused = await runAsBackgroundYouTubeTraffic(() => refreshAll({ force: true }));
const pausedState = state(["UCpaused_one", "UCpaused_two"]);
const pausedRequests = { ...requests };
youtubeRefusalGate.answered();

// 2. The feed itself is rate limited: the batch halts and no channel is charged.
db.prepare("UPDATE user_channels SET followed = 0").run();
follow("UChalted_one");
follow("UChalted_two");
mode = "rss-rate-limited";
const halted = await runAsBackgroundYouTubeTraffic(() => refreshAll({ force: true }));
const haltedState = state(["UChalted_one", "UChalted_two"]);

console.log("RESULT " + JSON.stringify({ paused, pausedState, pausedRequests, halted, haltedState }));
db.close();
