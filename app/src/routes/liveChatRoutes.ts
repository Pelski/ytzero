import type { Context, Hono } from "hono";
import { isChildUser } from "../childTime";
import { fetchLiveChat } from "../liveChat";
import { log } from "../logger";
import { pluginEnabled } from "../plugins";
import { isYouTubeRateLimitError } from "../youtubeRateLimit";
import { validYouTubeVideoId } from "../youtubeComments";

type ApiEnvironment = { Variables: { userId: number; sessionAdmin?: boolean; profileAdmin?: boolean } };
type Api = Hono<ApiEnvironment>;
type ApiContext = Context<ApiEnvironment>;

const MAX_CONTINUATION_LENGTH = 4_096;

export function registerLiveChatRoutes(api: Api, currentUserId: (context: ApiContext) => number): void {
  // A POST because the continuation token is opaque and long, and because the
  // answer is different on every call: nothing here may be cached.
  api.post("/videos/:id/live-chat", async (c) => {
    c.header("Cache-Control", "no-store");
    const uid = currentUserId(c);
    const videoId = c.req.param("id");
    if (!validYouTubeVideoId(videoId)) return c.json({ error: "invalid video id" }, 400);
    if (!pluginEnabled("live-chat")) return c.json({ error: "live chat is disabled" }, 403);
    // Child profiles never see live chat: it is unmoderated, and the watch page
    // already withholds it from them (and from live streams they may not open).
    if (await isChildUser(uid)) return c.json({ error: "restricted" }, 403);
    const body = await c.req.json<{ continuation?: unknown }>().catch(() => ({} as { continuation?: unknown }));
    const continuation = typeof body.continuation === "string" && body.continuation.length <= MAX_CONTINUATION_LENGTH
      ? body.continuation
      : undefined;
    try {
      return c.json(await fetchLiveChat(uid, videoId, continuation));
    } catch (error) {
      if (isYouTubeRateLimitError(error)) return c.json({ error: "rate limited" }, 429);
      log.warn("live_chat.fetch_failed", { videoId, error: error instanceof Error ? error.message : String(error) });
      return c.json({ error: "live chat unavailable" }, 502);
    }
  });
}
