import type { Context, Hono } from "hono";
import { database } from "../../database";
import { log } from "../../logger";
import { refreshChannel } from "../../refresher";
import { resolveChannelId } from "../../youtube";
import { feedVideos, feedWindow, pageNumber } from "./catalogQueries";
import { profileForClientCredentials } from "./identity";
import { listLocalPlaylists, localPlaylist } from "./playlists";
import { authenticated, channelMutation, errorMessage } from "./routeSupport";
import { channelThumbnails } from "./shapes";

const MAX_LOGIN_BODY_BYTES = 4096;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

/**
 * The account half of the dialect: whose subscriptions, whose feed.
 *
 * A client attaches its session cookie only to `/api/v1/auth/*`. Reading routes
 * accept whatever identifies a profile (token, existing application session);
 * routes that change state accept only a client token.
 */
export function registerAccountRoutes(app: Hono): void {
  /*
   * The form post a client signs in with. Invidious answers a browser here, so
   * the shape is a browser's: `email` and `password` fields and a 302 carrying
   * `Set-Cookie`, which the client reads without following. The email is the
   * profile's name and the password is a client token; the cookie it receives
   * is that same token, so revoking the token ends every session at once.
   */
  app.post("/login", async (c: Context) => {
    // Unauthenticated: a form with a profile name and a token is tiny, so anything larger is not read.
    if (Number(c.req.header("content-length") ?? 0) > MAX_LOGIN_BODY_BYTES) return c.text("Request too large", 413);
    const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
    const secret = typeof form.password === "string" ? form.password : "";
    const userId = await profileForClientCredentials(typeof form.email === "string" ? form.email : "", secret);
    if (userId === null) {
      log.info("invidious.login_refused");
      return c.text("Wrong username or password", 401);
    }
    const secure = new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";
    return new Response(null, {
      status: 302,
      headers: { Location: "/", "Set-Cookie": `SID=${encodeURIComponent(secret)}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}` },
    });
  });

  app.get("/api/v1/auth/feed", authenticated(async (c, { userId }) => {
    const { limit, offset } = feedWindow(c.req.query("max_results"), c.req.query("page"));
    // `notifications` is what a client shows as new; ours has no notion of unseen, so it stays empty.
    return c.json({ notifications: [], videos: await feedVideos(userId, limit, offset) });
  }));

  app.get("/api/v1/auth/subscriptions", authenticated(async (c, { userId }) => {
    const rows = await database.prepare(
      `SELECT ch.channel_id, COALESCE(ch.custom_title, ch.title) AS title, ch.thumbnail
         FROM channels ch
         JOIN user_channels uc ON uc.channel_id = ch.channel_id AND uc.user_id = ? AND uc.followed = 1
        WHERE ch.external = 0
        ORDER BY COALESCE(ch.custom_title, ch.title) COLLATE NOCASE`,
    ).all<{ channel_id: string; title: string; thumbnail: string | null }>(userId);
    return c.json(rows.map((row) => ({
      author: row.title,
      authorId: row.channel_id,
      authorUrl: `/channel/${row.channel_id}`,
      authorThumbnails: channelThumbnails(row.thumbnail),
    })));
  }));

  // Following from the app is following in the library, exactly as the web interface does it.
  app.post("/api/v1/auth/subscriptions/:id", channelMutation(async (c, { userId }) => {
    const channelId = c.req.param("id") ?? "";
    if (!CHANNEL_ID.test(channelId)) return c.json({ error: "unknown channel" }, 404);
    const known = await database.prepare("SELECT 1 FROM channels WHERE channel_id = ?").get(channelId);
    if (!known) {
      try {
        const info = await resolveChannelId(`https://www.youtube.com/channel/${channelId}`, userId);
        if (info.channelId !== channelId) return c.json({ error: "unknown channel" }, 404);
        await database.prepare("INSERT OR IGNORE INTO channels (channel_id, title, url, thumbnail) VALUES (?, ?, ?, ?)")
          .run(channelId, info.title, `https://www.youtube.com/channel/${channelId}`, info.thumbnail);
      } catch (error) {
        log.warn("invidious.subscribe_failed", { channelId, error: errorMessage(error) });
        return c.json({ error: "unknown channel" }, 404);
      }
      refreshChannel(channelId, userId).catch((error) => log.warn("invidious.subscribe_refresh_failed", { channelId, error: errorMessage(error) }));
    }
    await database.prepare(
      `INSERT INTO user_channels (user_id, channel_id, followed) VALUES (?, ?, 1)
       ON CONFLICT(user_id, channel_id) DO UPDATE SET followed = 1`,
    ).run(userId, channelId);
    await database.prepare("UPDATE channels SET external = 0 WHERE channel_id = ?").run(channelId);
    return c.body(null, 204);
  }));

  // Unfollowed, not forgotten: the channel and its videos stay, as unsubscribing in the web interface leaves them.
  app.delete("/api/v1/auth/subscriptions/:id", channelMutation(async (c, { userId }) => {
    await database.prepare("UPDATE user_channels SET followed = 0 WHERE user_id = ? AND channel_id = ?").run(userId, c.req.param("id") ?? "");
    return c.body(null, 204);
  }));

  app.get("/api/v1/auth/playlists", authenticated(async (c, { userId }) => c.json(await listLocalPlaylists(userId))));

  // Opening a playlist refetches that one playlist and replaces what the list said.
  app.get("/api/v1/auth/playlists/:id", authenticated(async (c, { userId }) => {
    const playlist = await localPlaylist(userId, c.req.param("id") ?? "", pageNumber(c.req.query("page")));
    return playlist ? c.json(playlist) : c.json({ error: "not found" }, 404);
  }));
}
