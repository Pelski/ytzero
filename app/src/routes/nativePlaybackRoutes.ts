import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { AUTH_SESSION_COOKIE, authMethod, validateSession } from "../auth";
import { bearerSessionToken } from "../deviceSessionAuth";
import { CAST_TICKET_TTL_MS, MEDIA_TICKET_TTL_MS, mediaTicketPath } from "../mediaTickets";
import { mediaTickets, nativePlaybackAccess, nativePlaybackSource } from "../nativePlayback";

const contentType = (kind: string) => kind === "hls" || kind === "direct-hls" || kind === "live-hls" ? "hls" : "progressive";

type Environment = { Variables: { userId: number; sessionAdmin?: boolean; profileAdmin?: boolean } };

export function registerNativePlaybackRoutes(api: Hono<Environment>, currentUserId: (c: Context<Environment>) => number) {
  api.post("/videos/:id/playback-ticket", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const sessionToken = bearerSessionToken(c.req.header("authorization"));
    if (!sessionToken) return c.json({ error: "device session required" }, 401);
    const userId = currentUserId(c);
    const videoId = c.req.param("id");
    const source = await nativePlaybackSource(userId, videoId);
    if ("error" in source) return c.json({ error: source.error }, source.status);
    if ("preparing" in source) {
      c.header("Retry-After", "2");
      return c.json({ preparing: true }, 202);
    }
    const ticket = mediaTickets.issue({ userId, videoId, sessionToken, kind: source.kind });
    const path = mediaTicketPath({ videoId, kind: source.kind });
    return c.json({ ticket, url: `${path}${path.includes("?") ? "&" : "?"}media_ticket=${ticket}`, content_type: contentType(source.kind), expires_in: MEDIA_TICKET_TTL_MS / 1000 });
  });

  api.put("/videos/:id/playback-ticket", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const sessionToken = bearerSessionToken(c.req.header("authorization"));
    const { ticket } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
    const access = await nativePlaybackAccess(currentUserId(c), c.req.param("id"));
    if ("error" in access) return c.json({ error: access.error }, access.status);
    if (!sessionToken || typeof ticket !== "string" || !mediaTickets.renew(ticket, currentUserId(c), c.req.param("id"), sessionToken)) {
      return c.json({ error: "expired media ticket" }, 401);
    }
    return c.json({ expires_in: MEDIA_TICKET_TTL_MS / 1000 });
  });

  api.delete("/videos/:id/playback-ticket", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const sessionToken = bearerSessionToken(c.req.header("authorization"));
    const { ticket } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
    const entry = typeof ticket === "string" ? mediaTickets.read(ticket) : null;
    if (entry && entry.userId === currentUserId(c) && entry.videoId === c.req.param("id") && entry.sessionToken === sessionToken) mediaTickets.revoke(ticket);
    return c.json({ ok: true });
  });

  // Google Cast receivers fetch media themselves, without the browser's
  // cookies. The browser exchanges its session for a longer-lived capability
  // that the session's expiry, logout or a profile change still revokes.
  api.post("/videos/:id/cast-ticket", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const userId = currentUserId(c);
    const sessionless = ["none", "proxy_header"].includes(authMethod());
    const sessionToken = sessionless ? null : bearerSessionToken(c.req.header("authorization")) ?? getCookie(c, AUTH_SESSION_COOKIE) ?? null;
    const session = sessionToken ? await validateSession(sessionToken) : null;
    if (!sessionless && !session) return c.json({ error: "session required" }, 401);
    const videoId = c.req.param("id");
    const source = await nativePlaybackSource(userId, videoId);
    if ("error" in source) return c.json({ error: source.error }, source.status);
    if ("preparing" in source) {
      c.header("Retry-After", "2");
      return c.json({ preparing: true }, 202);
    }
    const ticket = mediaTickets.issue({ userId, videoId, sessionToken, kind: source.kind, allowProfileSwitch: session?.scope === "account" }, CAST_TICKET_TTL_MS);
    const path = mediaTicketPath({ videoId, kind: source.kind });
    return c.json({ ticket, url: `${path}${path.includes("?") ? "&" : "?"}media_ticket=${ticket}`, content_type: contentType(source.kind) });
  });

  api.delete("/videos/:id/cast-ticket", async (c) => {
    const { ticket } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
    const entry = typeof ticket === "string" ? mediaTickets.read(ticket) : null;
    if (entry && entry.userId === currentUserId(c) && entry.videoId === c.req.param("id")) mediaTickets.revoke(ticket);
    return c.json({ ok: true });
  });
}
