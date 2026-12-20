import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runIsolatedTestFile } from "../../../tests/isolatedTestFile";

const ISOLATION_FLAG = "YTZERO_INVIDIOUS_API_TEST_ISOLATED";
if (process.env[ISOLATION_FLAG] !== "1") {
  test("Invidious API suite runs in an isolated application runtime", async () => {
    await runIsolatedTestFile("src/compat/invidious/invidiousApi.test.ts", ISOLATION_FLAG);
  }, 60_000);
} else {
  const root = mkdtempSync(resolve(tmpdir(), "ytzero-invidious-api-"));
  process.env.DB_PATH = resolve(root, "db", "test.db");
  process.env.AVATAR_DIR = resolve(root, "avatars");
  process.env.DOWNLOADS_DIR = resolve(root, "downloads");
  process.env.LOG_PATH = resolve(root, "logs", "ytzero.log");
  delete process.env.YTZERO_INVIDIOUS_COMPAT;
  delete process.env.YTZERO_AUTH_DISABLE;
  delete process.env.YTZERO_AUTH_METHOD;
  mkdirSync(process.env.DOWNLOADS_DIR, { recursive: true });

  // The only network-facing collaborators are replaced; everything else is the real application runtime.
  const realSubtitles = await import("../../subtitleAvailability");
  mock.module("../../subtitleAvailability", () => ({
    ...realSubtitles,
    availableSubtitlesForVideo: async () => [{ lang: "en", label: "English", tracks: ["en"] }],
    subtitleStreamForVideo: async () => null,
  }));
  // The progressive source is YouTube itself; its bounded range answers are simulated over a known 10-byte file.
  const upstream = new TextEncoder().encode("ABCDEFGHIJ");
  const upstreamCalls: string[] = [];
  const realDownloader = await import("../../downloader");
  // What the conversion for Apple players answers for a kept file; a test swaps it to model a file that is not H.264/AAC.
  let keptCopy = async (path: string): Promise<{ path: string; transcoded: boolean } | null> => ({ path, transcoded: false });
  mock.module("../../downloader", () => ({
    ...realDownloader,
    ensureMobilePlayback: (path: string) => keptCopy(path),
    getDirectVideoResponse: async (_user: number, _video: string, range: string | null) => {
      upstreamCalls.push(String(range));
      const match = /bytes=(\d+)-(\d*)/.exec(range ?? "bytes=0-")!;
      const start = Number(match[1]);
      if (start >= upstream.length) return new Response(null, { status: 416 });
      const end = Math.min(match[2] ? Number(match[2]) : Infinity, start + 3, upstream.length - 1);
      return new Response(upstream.slice(start, end + 1), { status: 206, headers: { "Content-Range": `bytes ${start}-${end}/${upstream.length}` } });
    },
  }));
  const realDownloadConfig = await import("../../downloadConfig");
  mock.module("../../downloadConfig", () => ({ ...realDownloadConfig, ytdlpStatus: async () => "2026.01.01" }));
  const realYoutube = await import("../../youtube");
  mock.module("../../youtube", () => ({
    ...realYoutube,
    searchYouTube: async () => ({
      results: [{ videoId: "searchVid01", title: "Found", thumbnail: "", duration: "3:21", channelId: "UCsearch", channelTitle: "Searched", channelAvatar: null, viewCount: 42, published: { value: 2, unit: "year" } }],
      channels: [{ channelId: "UCsearch", title: "Searched", thumbnail: "", handle: "@s", subscriberCount: "10K", videoCount: "5" }],
    }),
  }));

  const { Hono } = await import("hono");
  const { db, setSetting } = await import("../../db");
  const { effectivePermissions, ensureAccessControl, updateProfileAccess } = await import("../../accessControl");
  const { createSession } = await import("../../auth");
  const { acquireMaintenance } = await import("../../maintenance");
  const { registerInvidiousCompat } = await import("./index");
  const { setInvidiousCompatEnabled } = await import("./policy");
  const { createClientToken, revokeClientToken } = await import("./tokens");
  const { signedCaptionPath, signedMediaUrl } = await import("./signedLinks");

  const app = new Hono();
  registerInvidiousCompat(app);
  const request = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
    app.request(`http://localhost${path}`, init);
  const basic = (name: string, token: string) => ({ Authorization: `Basic ${Buffer.from(`${name}:${token}`).toString("base64")}` });

  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const media = resolve(root, "downloads", "mediaVid0001.mp4");
  const body = "0123456789abcdefghij";

  let ownerId = 0;
  let otherId = 0;
  let childId = 0;
  let ownerToken = "";
  let ownerTokenId = "";
  let otherToken = "";
  let childToken = "";

  beforeAll(async () => {
    ownerId = (db.prepare("SELECT id FROM users ORDER BY id LIMIT 1").get() as { id: number }).id;
    db.prepare("UPDATE users SET name = 'Anna Maria' WHERE id = ?").run(ownerId);
    otherId = Number(db.prepare("INSERT INTO users (name) VALUES ('Bert')").run().lastInsertRowid);
    childId = Number(db.prepare("INSERT INTO users (name, is_child) VALUES ('Kid', 1)").run().lastInsertRowid);
    // The application initializes its permission policy at start-up; profiles created above are assigned to it here.
    await ensureAccessControl();
    const owner = await createClientToken(ownerId, "Living room");
    ownerToken = owner.token;
    ownerTokenId = owner.id;
    otherToken = (await createClientToken(otherId, "")).token;
    childToken = (await createClientToken(childId, "")).token;

    db.prepare("INSERT INTO channels (channel_id, title, url, thumbnail, subscriber_count) VALUES ('UCfollowed00000000000000', 'Followed', '', 'https://img.test/c.jpg', '1.5K subscribers')").run();
    db.prepare("INSERT INTO channels (channel_id, title, url) VALUES ('UCstranger00000000000000', 'Stranger', '')").run();
    db.prepare("INSERT INTO user_channels (user_id, channel_id, followed) VALUES (?, 'UCfollowed00000000000000', 1)").run(ownerId);
    const insertVideo = db.prepare(
      "INSERT INTO videos (video_id, channel_id, title, description, published_at, duration, views) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    insertVideo.run("followedV01", "UCfollowed00000000000000", "Newest <b>video</b>", "desc <i>x</i>", daysAgo(1), "4:05", 100);
    insertVideo.run("followedV02", "UCfollowed00000000000000", "Older video", "", daysAgo(2), "1:00", 7);
    insertVideo.run("strangerV01", "UCstranger00000000000000", "Not followed", "", daysAgo(0.5), "1:00", 1);
    insertVideo.run("mediaVid0001", "UCfollowed00000000000000", "Downloaded", "", daysAgo(30), "0:20", 1);
    db.prepare("INSERT INTO user_playlists (name, user_id) VALUES ('Mine', ?)").run(ownerId);
    const playlistId = (db.prepare("SELECT id FROM user_playlists WHERE user_id = ?").get(ownerId) as { id: number }).id;
    db.prepare("INSERT INTO user_playlist_videos (playlist_id, video_id, position) VALUES (?, 'followedV02', 0)").run(playlistId);

    writeFileSync(media, body);
    writeFileSync(resolve(root, "downloads", "mediaVid0001.en.vtt"), "WEBVTT\n\n00:00.000 --> 00:01.000\nhello\n");
    db.prepare("INSERT INTO downloads (video_id, status, path, quality) VALUES ('mediaVid0001', 'done', ?, '720')").run(media);
    db.prepare("INSERT INTO download_owners (user_id, video_id) VALUES (?, 'mediaVid0001')").run(ownerId);
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  describe("availability", () => {
    test("does not exist until enabled", async () => {
      for (const path of ["/api/v1/stats", "/api/v1/videos/followedV01", "/api/v1/media/followedV01", "/companion/api/v1/captions/followedV01"]) {
        const response = await request(path);
        expect(response.status).toBe(404);
      }
      expect((await request("/login", { method: "POST", body: new URLSearchParams({ email: "x", password: "y" }) })).status).toBe(404);
      await setInvidiousCompatEnabled(true);
      expect((await request("/api/v1/stats")).status).toBe(200);
    });

    test("an unimplemented endpoint is a 404, not the session-guarded API", async () => {
      const response = await request("/api/v1/nonsense", { headers: basic("Anna Maria", ownerToken) });
      expect(response.status).toBe(404);
    });
  });

  describe("authentication when the application requires a login", () => {
    beforeAll(async () => { await setSetting("auth_method", "shared"); });
    afterAll(async () => { await setSetting("auth_method", "none"); });

    test("a request with no credentials is refused and told to ask for them", async () => {
      const response = await request("/api/v1/auth/feed");
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain("Basic");
    });

    test("a valid token works as Basic (name or derived login), Bearer or the SID cookie", async () => {
      for (const headers of [
        basic("Anna Maria", ownerToken),
        basic("anna_maria", ownerToken),
        { Authorization: `Bearer ${ownerToken}` },
        { Cookie: `SID=${ownerToken}` },
      ]) expect((await request("/api/v1/auth/feed", { headers })).status).toBe(200);
    });

    test("a token presented with another profile's name, a bad secret or a malformed one is refused", async () => {
      expect((await request("/api/v1/auth/feed", { headers: basic("Bert", ownerToken) })).status).toBe(401);
      expect((await request("/api/v1/auth/feed", { headers: basic("Anna Maria", `ytz_${"0".repeat(64)}`) })).status).toBe(401);
      expect((await request("/api/v1/auth/feed", { headers: basic("Anna Maria", "password") })).status).toBe(401);
    });

    test("a revoked token stops working immediately, others keep working", async () => {
      const extra = await createClientToken(ownerId, "Phone");
      expect((await request("/api/v1/auth/feed", { headers: basic("Anna Maria", extra.token) })).status).toBe(200);
      expect(await revokeClientToken(ownerId, extra.id)).toBe(true);
      expect((await request("/api/v1/auth/feed", { headers: basic("Anna Maria", extra.token) })).status).toBe(401);
      expect((await request("/api/v1/auth/feed", { headers: basic("Anna Maria", ownerToken) })).status).toBe(200);
      expect(await revokeClientToken(otherId, ownerTokenId)).toBe(false);
    });

    test("a token cannot be used through someone else's login form and each token serves only its own profile", async () => {
      const wrong = await request("/login", { method: "POST", body: new URLSearchParams({ email: "Bert", password: ownerToken }) });
      expect(wrong.status).toBe(401);
      const ok = await request("/login", { method: "POST", body: new URLSearchParams({ email: "Anna Maria", password: ownerToken }) });
      expect(ok.status).toBe(302);
      expect(ok.headers.get("set-cookie")).toContain(`SID=${ownerToken}`);
      const subscriptions = await (await request("/api/v1/auth/subscriptions", { headers: basic("Bert", otherToken) })).json() as unknown[];
      expect(subscriptions).toEqual([]);
    });

    test("a restricted profile gets nothing from this API", async () => {
      expect((await request("/api/v1/auth/feed", { headers: basic("Kid", childToken) })).status).toBe(401);
    });

    test("state changes need a client token; a cookie identity is refused", async () => {
      const response = await request("/api/v1/auth/subscriptions/UCstranger00000000000000", { method: "POST" });
      expect(response.status).toBe(401);
      const bad = await request("/api/v1/auth/subscriptions/not-a-channel", { method: "POST", headers: basic("Anna Maria", ownerToken) });
      expect(bad.status).toBe(404);
      const follow = await request("/api/v1/auth/subscriptions/UCstranger00000000000000", { method: "POST", headers: basic("Anna Maria", ownerToken) });
      expect(follow.status).toBe(204);
      const list = await (await request("/api/v1/auth/subscriptions", { headers: basic("Anna Maria", ownerToken) })).json() as { authorId: string }[];
      expect(list.map((item) => item.authorId).sort()).toEqual(["UCfollowed00000000000000", "UCstranger00000000000000"]);
      const crossSite = await request("/api/v1/auth/subscriptions/UCstranger00000000000000", { method: "DELETE", headers: { ...basic("Anna Maria", ownerToken), Origin: "https://evil.example" } });
      expect(crossSite.status).toBe(403);
      const sameSite = await request("/api/v1/auth/subscriptions/UCstranger00000000000000", { method: "DELETE", headers: { ...basic("Anna Maria", ownerToken), Origin: "http://localhost" } });
      expect(sameSite.status).toBe(204);
      const oversized = await request("/login", { method: "POST", headers: { "Content-Length": "100000" }, body: new URLSearchParams({ email: "x", password: "y" }) });
      expect(oversized.status).toBe(413);
    });

    test("a Basic header that is not a client token does not hide the SID cookie", async () => {
      // A reverse proxy doing its own Basic auth sends its credentials on every request.
      const proxy = basic("proxy-user", "proxy-password");
      const subscriptions = async (headers: Record<string, string>) =>
        (await (await request("/api/v1/auth/subscriptions", { headers })).json() as { authorId: string }[]).map((item) => item.authorId);
      expect(await subscriptions({ ...proxy, Cookie: `SID=${ownerToken}` })).toEqual(["UCfollowed00000000000000"]);
      expect(await subscriptions({ ...proxy, Cookie: `SID=${otherToken}` })).toEqual([]);
      expect((await request("/api/v1/auth/subscriptions", { headers: proxy })).status).toBe(401);
    });

    test("a paired device's bearer session is the profile it was paired with, even with no cookie", async () => {
      const owner = await createSession(ownerId, "account");
      const bert = await createSession(otherId, "account");
      const kid = await createSession(childId, "account");
      const subscriptions = async (token: string) => await request("/api/v1/auth/subscriptions", { headers: { Authorization: `Bearer ${token}` } });
      expect(await (await subscriptions(owner)).json()).toHaveLength(1);
      expect(await (await subscriptions(bert)).json()).toEqual([]);
      expect((await subscriptions(kid)).status).toBe(401);
      expect((await subscriptions(crypto.randomUUID())).status).toBe(401);
    });

    test("following obeys the profile's channels permission and the Child Lock; administrators are exempt", async () => {
      const url = "/api/v1/auth/subscriptions/UCstranger00000000000000";
      const bert = basic("Bert", otherToken);
      const follows = async () => db.prepare("SELECT followed FROM user_channels WHERE user_id = ? AND channel_id = 'UCstranger00000000000000'").get(otherId) as { followed: number } | null;
      const groupId = (await effectivePermissions(otherId)).group_id;
      try {
        await updateProfileAccess(otherId, groupId, { channels: "deny" });
        expect((await request(url, { method: "POST", headers: bert })).status).toBe(403);
        expect((await request(url, { method: "DELETE", headers: bert })).status).toBe(403);
        expect(await follows()).toBeNull();

        await updateProfileAccess(otherId, groupId, {});
        await setSetting("child_lock_enabled", "1");
        await setSetting("child_lock_pin_hash", "not-a-real-hash");
        expect((await request(url, { method: "POST", headers: bert })).status).toBe(423);
        expect(await follows()).toBeNull();
        // The primary profile is the administrator: the lock protects the others from changing things.
        expect((await request(url, { method: "POST", headers: basic("Anna Maria", ownerToken) })).status).toBe(204);
        await request(url, { method: "DELETE", headers: basic("Anna Maria", ownerToken) });

        await setSetting("child_lock_enabled", "0");
        expect((await request(url, { method: "POST", headers: bert })).status).toBe(204);
        expect((await follows())?.followed).toBe(1);
        expect((await request(url, { method: "DELETE", headers: bert })).status).toBe(204);
      } finally {
        await setSetting("child_lock_enabled", "0");
        await updateProfileAccess(otherId, groupId, {});
        db.prepare("DELETE FROM user_channels WHERE user_id = ? AND channel_id = 'UCstranger00000000000000'").run(otherId);
      }
    });

    test("following waits out a restore or migration with a retryable 503", async () => {
      const url = "/api/v1/auth/subscriptions/UCstranger00000000000000";
      const release = await acquireMaintenance("test restore");
      try {
        const refused = await request(url, { method: "POST", headers: basic("Anna Maria", ownerToken) });
        expect(refused.status).toBe(503);
        expect(refused.headers.get("retry-after")).toBe("2");
        expect((await request(url, { method: "DELETE", headers: basic("Anna Maria", ownerToken) })).status).toBe(503);
        expect((await request("/api/v1/auth/feed", { headers: basic("Anna Maria", ownerToken) })).status).toBe(200);
      } finally {
        release();
      }
      expect((await request(url, { method: "POST", headers: basic("Anna Maria", ownerToken) })).status).toBe(204);
      await request(url, { method: "DELETE", headers: basic("Anna Maria", ownerToken) });
    });
  });

  describe("endpoint shapes (authentication method none)", () => {
    test("a cookie-less request cannot change state even when the application itself is open", async () => {
      expect((await request("/api/v1/auth/subscriptions/UCstranger00000000000000", { method: "POST" })).status).toBe(401);
    });

    test("stats identifies as Invidious", async () => {
      expect(await (await request("/api/v1/stats")).json()).toMatchObject({ software: { name: "invidious" } });
      expect((await request("/api/v1/config")).status).toBe(404);
    });

    test("trending, popular and the account feed are the profile's own subscriptions, newest first", async () => {
      for (const path of ["/api/v1/trending", "/api/v1/popular"]) {
        const videos = await (await request(path)).json() as { videoId: string; lengthSeconds: number; authorId: string }[];
        expect(videos.map((video) => video.videoId)).toEqual(["followedV01", "followedV02", "mediaVid0001"]);
        expect(videos[0]).toMatchObject({ videoId: "followedV01", lengthSeconds: 245, authorId: "UCfollowed00000000000000", type: "video" });
        expect(videos.some((video) => video.videoId === "strangerV01")).toBe(false);
      }
      const page1 = await (await request("/api/v1/auth/feed?max_results=2&page=1")).json() as { notifications: unknown[]; videos: { videoId: string }[] };
      const page2 = await (await request("/api/v1/auth/feed?max_results=2&page=2")).json() as { videos: { videoId: string }[] };
      expect(page1.notifications).toEqual([]);
      expect(page1.videos.map((video) => video.videoId)).toEqual(["followedV01", "followedV02"]);
      expect(page2.videos.map((video) => video.videoId)).toEqual(["mediaVid0001"]);
    });

    test("search returns channels and videos in the client shape; later pages are empty", async () => {
      const results = await (await request("/api/v1/search?q=found")).json() as { type: string; videoId?: string; authorId: string; lengthSeconds?: number }[];
      expect(results.map((item) => item.type)).toEqual(["channel", "video"]);
      expect(results[1]).toMatchObject({ videoId: "searchVid01", authorId: "UCsearch", lengthSeconds: 201, publishedText: "2 years ago" });
      expect((await (await request("/api/v1/search?q=found&type=video")).json() as { type: string }[]).map((item) => item.type)).toEqual(["video"]);
      expect(await (await request("/api/v1/search?q=found&page=2")).json()).toEqual([]);
      expect(await (await request("/api/v1/search?q=")).json()).toEqual([]);
    });

    test("channel documents and tabs come from the library", async () => {
      const channel = await (await request("/api/v1/channels/UCfollowed00000000000000")).json() as Record<string, any>;
      expect(channel).toMatchObject({ type: "channel", authorId: "UCfollowed00000000000000", author: "Followed", subCount: 1500 });
      expect(channel.latestVideos.map((video: { videoId: string }) => video.videoId)).toEqual(["followedV01", "followedV02", "mediaVid0001"]);
      const tab = await (await request("/api/v1/channels/UCfollowed00000000000000/videos")).json() as { videos: unknown[]; continuation: string | null };
      expect(tab.videos).toHaveLength(3);
      expect(tab.continuation).toBeNull();
      expect((await request("/api/v1/channels/UCunknown")).status).toBe(404);
    });

    test("a video document names signed, profile-bound links and escapes markup", async () => {
      const detail = await (await request("/api/v1/videos/followedV01")).json() as Record<string, any>;
      expect(detail).toMatchObject({ videoId: "followedV01", lengthSeconds: 245, descriptionHtml: "desc &lt;i&gt;x&lt;/i&gt;", adaptiveFormats: [] });
      expect(detail.formatStreams).toHaveLength(1);
      const stream = new URL(detail.formatStreams[0].url);
      expect(stream.pathname).toBe("/api/v1/media/followedV01");
      expect(stream.searchParams.get("u")).toBe(String(ownerId));
      expect(stream.searchParams.get("signature")).toMatch(/^[0-9a-f]{64}$/);
      expect(detail.captions).toEqual([expect.objectContaining({ label: "English", language_code: "en", languageCode: "en" })]);
      expect(detail.captions[0].url).toStartWith("/api/v1/captions/followedV01?lang=en&u=");
    });

    test("an id that is not a YouTube video id never reaches YouTube", async () => {
      expect((await request("/api/v1/videos/..%2Fetc")).status).toBe(400);
      expect((await request("/api/v1/videos/a")).status).toBe(400);
      expect((await request("/api/v1/comments/a")).status).toBe(400);
    });

    test("account playlists wear the prefix clients route by, and belong to their owner", async () => {
      const playlists = await (await request("/api/v1/auth/playlists")).json() as { playlistId: string; videos: { videoId: string }[] }[];
      expect(playlists).toHaveLength(1);
      expect(playlists[0].playlistId).toStartWith("IVPLytz");
      expect(playlists[0].videos.map((video) => video.videoId)).toEqual(["followedV02"]);
      expect((await request(`/api/v1/auth/playlists/${playlists[0].playlistId}`)).status).toBe(200);
      expect((await request(`/api/v1/playlists/${playlists[0].playlistId}`)).status).toBe(200);
      await setSetting("auth_method", "shared");
      try {
        expect((await request(`/api/v1/auth/playlists/${playlists[0].playlistId}`, { headers: basic("Bert", otherToken) })).status).toBe(404);
      } finally { await setSetting("auth_method", "none"); }
    });
  });

  describe("signed media and caption links", () => {
    const origin = "http://localhost";
    const pathOf = (url: string) => url.replace(origin, "");

    test("a valid link serves the downloaded file with bounded byte ranges", async () => {
      const link = pathOf(await signedMediaUrl(origin, ownerId, "mediaVid0001"));
      const whole = await request(link);
      expect(whole.status).toBe(200);
      expect(await whole.text()).toBe(body);
      const ranged = await request(link, { headers: { Range: "bytes=5-9" } });
      expect(ranged.status).toBe(206);
      expect(ranged.headers.get("content-range")).toBe("bytes 5-9/20");
      expect(await ranged.text()).toBe("56789");
      const head = await request(link, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("content-length")).toBe("20");
      expect((await request(link, { headers: { Range: "bytes=99-" } })).status).toBe(416);
    });

    test("a download that is not H.264/AAC is served as its converted copy, and relayed while there is none", async () => {
      const converted = resolve(root, "mobile-copy.mp4");
      writeFileSync(converted, "CONVERTED-COPY");
      const link = pathOf(await signedMediaUrl(origin, ownerId, "mediaVid0001"));
      const detail = async () => (await (await request("/api/v1/videos/mediaVid0001")).json() as { formatStreams: { type: string; qualityLabel: string }[] }).formatStreams[0];
      try {
        keptCopy = async () => ({ path: converted, transcoded: true });
        expect(await (await request(link)).text()).toBe("CONVERTED-COPY");
        expect(await detail()).toMatchObject({ type: 'video/mp4; codecs="avc1.640028, mp4a.40.2"', qualityLabel: "720p" });

        // Not convertible (no ffmpeg, unreadable file): the original is never handed to a client that was promised H.264/AAC.
        keptCopy = async () => null;
        upstreamCalls.length = 0;
        const relayed = await request(link, { headers: { Range: "bytes=2-" } });
        expect(await relayed.text()).toBe("CDEF");
        expect(upstreamCalls).toEqual(["bytes=2-"]);
        expect(await detail()).toMatchObject({ type: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"', qualityLabel: "360p" });
      } finally {
        keptCopy = async (path) => ({ path, transcoded: false });
      }
    });

    test("a video that is not downloaded is relayed from the progressive source in bounded ranges", async () => {
      const link = pathOf(await signedMediaUrl(origin, ownerId, "followedV01"));
      upstreamCalls.length = 0;
      const ranged = await request(link, { headers: { Range: "bytes=2-" } });
      expect(ranged.status).toBe(206);
      expect(ranged.headers.get("content-range")).toBe("bytes 2-5/10");
      expect(await ranged.text()).toBe("CDEF");
      const head = await request(link, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("content-length")).toBe("10");
      expect(await head.text()).toBe("");
      // A plain GET is a downloader: it gets the whole file, assembled chunk by chunk.
      const whole = await request(link);
      expect(whole.status).toBe(200);
      expect(await whole.text()).toBe("ABCDEFGHIJ");
      expect(upstreamCalls).toEqual(["bytes=2-", "bytes=0-0", "bytes=0-", "bytes=4-", "bytes=8-"]);
    });

    test("members-only, private, unavailable and live videos are not relayed", async () => {
      for (const [id, column, value] of [["followedV02", "members_only", 1], ["followedV02", "is_private", 1], ["followedV02", "is_unavailable", 1], ["followedV02", "live_status", "live"]] as const) {
        db.prepare(`UPDATE videos SET ${column} = ? WHERE video_id = ?`).run(value, id);
        try {
          expect((await request(pathOf(await signedMediaUrl(origin, ownerId, id)))).status).toBe(409);
        } finally {
          db.prepare(`UPDATE videos SET ${column} = ? WHERE video_id = ?`).run(column === "live_status" ? "none" : 0, id);
        }
      }
    });

    test("a tampered, wrong-video, wrong-profile or expired link is refused", async () => {
      const link = pathOf(await signedMediaUrl(origin, ownerId, "mediaVid0001"));
      const url = new URL(link, origin);
      const forged = new URL(url);
      forged.searchParams.set("u", String(otherId));
      expect((await request(forged.pathname + forged.search)).status).toBe(403);
      expect((await request(link.replace("mediaVid0001", "followedV01"))).status).toBe(403);
      // Flip the first hex digit; replacing it with a fixed "0" left the link valid whenever it already began with 0.
      expect((await request(link.replace(/signature=([0-9a-f])/, (_, digit: string) => `signature=${digit === "0" ? "1" : "0"}`))).status).toBe(403);
      expect((await request(`/api/v1/media/mediaVid0001`)).status).toBe(403);
      const expired = pathOf(await signedMediaUrl(origin, ownerId, "mediaVid0001", Date.now() - 24 * 3600 * 1000));
      expect((await request(expired)).status).toBe(403);
      const forChild = pathOf(await signedMediaUrl(origin, childId, "mediaVid0001"));
      expect((await request(forChild)).status).toBe(403);
    });

    test("a malformed video id is not found and never looked up", async () => {
      expect((await request("/api/v1/media/..%2Fsecret?u=1&expires=1&signature=0")).status).toBe(404);
    });

    test("captions are served as WebVTT from a signed path, on both prefixes, and not for another language", async () => {
      const path = await signedCaptionPath(ownerId, "mediaVid0001", "en");
      for (const prefix of ["", "/companion"]) {
        const response = await request(prefix + path);
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toContain("text/vtt");
        expect(await response.text()).toContain("hello");
      }
      expect((await request(path.replace("lang=en", "lang=de"))).status).toBe(403);
      expect((await request(path.replace(/signature=([0-9a-f])/, (_, first: string) => `signature=${first === "f" ? "0" : "f"}`))).status).toBe(403);
    });
  });
}
