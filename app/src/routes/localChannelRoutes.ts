import type { Context, Hono } from "hono";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { publishAppEventForUser } from "../appEvents";
import { database } from "../database";
import { childStatus } from "../childTime";
import { createLocalChannel, LocalChannelError, localChannelFolder, localVideoPath, scanLocalChannel } from "../localChannels";

type Environment = { Variables: { userId: number; sessionAdmin?: boolean; profileAdmin?: boolean } };
type Api = Hono<Environment>;
type ApiContext = Context<Environment>;

export function registerLocalChannelRoutes(api: Api, access: { currentUserId: (c: ApiContext) => number; isAdmin: (c: ApiContext) => boolean }): void {
  api.post("/local-channels", async (c) => {
    if (!access.isAdmin(c)) return c.json({ error: "admin only" }, 403);
    const body = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({})) as { folder?: unknown; name?: unknown };
    if (typeof body.folder !== "string" || (body.name != null && typeof body.name !== "string")) return c.json({ error: "folder and name must be strings" }, 400);
    try {
      const created = await createLocalChannel(body.folder, body.name as string | undefined, access.currentUserId(c));
      publishAppEventForUser("live", access.currentUserId(c));
      return c.json(created, 201);
    } catch (error) {
      if (error instanceof LocalChannelError) return c.json({ error: error.message }, error.status);
      throw error;
    }
  });

  api.get("/local-channels/:id", async (c) => {
    if (!access.isAdmin(c)) return c.json({ error: "admin only" }, 403);
    const channel = await localChannelFolder(c.req.param("id"));
    return channel ? c.json(channel) : c.json({ error: "not found" }, 404);
  });

  api.post("/local-channels/:id/scan", async (c) => {
    if (!access.isAdmin(c)) return c.json({ error: "admin only" }, 403);
    try {
      const result = await scanLocalChannel(c.req.param("id"));
      publishAppEventForUser("live", access.currentUserId(c));
      return c.json(result);
    } catch (error) {
      if (error instanceof LocalChannelError) return c.json({ error: error.message }, error.status);
      throw error;
    }
  });

  api.on(["GET", "HEAD"], "/local-videos/:id/media", async (c) => {
    if ((await childStatus(access.currentUserId(c))).locked) return c.json({ error: "playback restricted" }, 403);
    const id = c.req.param("id");
    const allowed = await database.prepare(`SELECT 1 FROM local_videos lv
      JOIN user_channels uc ON uc.channel_id=lv.channel_id
      WHERE lv.video_id=? AND uc.user_id=? AND uc.followed=1`).get(id, access.currentUserId(c));
    if (!allowed) return c.json({ error: "not found" }, 404);
    const path = await localVideoPath(id);
    if (!path) return c.json({ error: "video file is not available" }, 404);
    const file = await stat(path).catch(() => null);
    if (!file?.isFile()) return c.json({ error: "video file is not available" }, 404);
    const size = file.size;
    const contentType = extname(path).toLowerCase() === ".webm" ? "video/webm" : "video/mp4";
    const headers: Record<string, string> = {
      "Content-Type": contentType, "Accept-Ranges": "bytes", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    };
    if (size === 0) return new Response(null, { status: 404, headers });
    const range = c.req.header("range");
    let start = 0;
    let end = size - 1;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
      if (match[1]) {
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : size - 1;
      } else {
        const suffix = Number(match[2]);
        if (!Number.isSafeInteger(suffix) || suffix <= 0) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
        start = Math.max(0, size - suffix);
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start || start < 0) {
        return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
      }
      end = Math.min(end, size - 1);
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    headers["Content-Length"] = String(range ? end - start + 1 : size);
    const status = range ? 206 : 200;
    if (c.req.method === "HEAD") return new Response(null, { status, headers });
    // A file slice streams from disk at the client's pace; Readable.toWeb() in Bun buffers the whole range.
    return new Response(Bun.file(path).slice(start, end + 1), { status, headers });
  });
}
