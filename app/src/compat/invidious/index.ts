import { Hono, type Context, type Next } from "hono";
import { log } from "../../logger";
import { registerAccountRoutes } from "./accountRoutes";
import { registerBrowseRoutes } from "./browseRoutes";
import { registerMediaRoutes } from "./mediaRoutes";
import { invidiousCompatEnabled } from "./policy";

/**
 * Speaking Invidious, so that clients written for it (Yattee, Clipious,
 * FreeTube) can use this server.
 *
 * Everything lives in this folder. The routes are registered on the outer app
 * ahead of the `/api` router, because their paths (`/api/v1/...`) sit under it
 * and clients cannot satisfy the application's session middleware; they carry a
 * per-profile client token or a signed link instead. The whole surface is
 * guarded by one runtime check and does not exist until an administrator (or
 * `YTZERO_INVIDIOUS_COMPAT=1`) opens it.
 */
export function registerInvidiousCompat(app: Hono): void {
  const compat = new Hono();
  const guard = async (c: Context, next: Next) => {
    if (!await invidiousCompatEnabled()) return c.json({ error: "not found" }, 404);
    await next();
  };
  compat.use("/api/v1/*", guard);
  compat.use("/companion/*", guard);
  compat.use("/login", async (c, next) => c.req.method === "POST" ? guard(c, next) : next());

  registerBrowseRoutes(compat);
  registerAccountRoutes(compat);
  registerMediaRoutes(compat);
  // An unimplemented endpoint is a plain 404, not a fall-through to the application's session-guarded API.
  compat.all("/api/v1/*", (c) => c.json({ error: "not found" }, 404));

  app.route("/", compat);
  log.info("invidious.compat_registered");
}
