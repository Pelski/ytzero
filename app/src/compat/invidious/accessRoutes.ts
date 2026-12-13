import type { Context, Hono } from "hono";
import { isChildUser } from "../../childTime";
import { requestOrigin } from "../../auth";
import { database } from "../../database";
import { profileUsername } from "../../profileCredentials";
import {
  ClientTokenError,
  createClientToken,
  listClientTokens,
  MAX_TOKENS_PER_PROFILE,
  revokeClientToken,
} from "./tokens";
import { invidiousCompatEnabled, invidiousCompatEnvironment, setInvidiousCompatEnabled } from "./policy";

type ApiEnvironment = { Variables: { userId: number; sessionAdmin?: boolean; profileAdmin?: boolean; permissionGroupUuid?: string } };
type Api = Hono<ApiEnvironment>;
type ApiContext = Context<ApiEnvironment>;

/**
 * Where the application's own UI manages the Invidious API: the administrator's
 * switch and each profile's client tokens. Minting a credential is something a
 * signed-in person does for themselves, so a token is created for the active
 * profile only, shown once in the response, and never retrievable again.
 */
export function registerInvidiousAccessRoutes(
  api: Api,
  access: { currentUserId: (context: ApiContext) => number; isAdmin: (context: ApiContext) => boolean },
): void {
  const { currentUserId, isAdmin } = access;

  api.get("/invidious/status", async (c) => {
    const userId = currentUserId(c);
    c.header("Cache-Control", "private, no-store");
    const environment = invidiousCompatEnvironment();
    const profile = await database.prepare("SELECT name FROM users WHERE id = ?").get<{ name: string }>(userId);
    return c.json({
      enabled: await invidiousCompatEnabled(),
      environment_managed: environment !== null,
      can_manage: isAdmin(c),
      // A restricted profile gets no tokens: the API serves a library without the limits applied to it.
      tokens_allowed: !await isChildUser(userId),
      max_tokens: MAX_TOKENS_PER_PROFILE,
      server_url: requestOrigin(c),
      username: profileUsername(profile?.name, userId),
      tokens: await listClientTokens(userId),
    });
  });

  api.put("/invidious/policy", async (c) => {
    if (!isAdmin(c)) return c.json({ error: "admin only" }, 403);
    if (invidiousCompatEnvironment() !== null) return c.json({ error: "managed by environment" }, 409);
    const body = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({})) as { enabled?: unknown };
    if (typeof body.enabled !== "boolean") return c.json({ error: "enabled must be boolean" }, 400);
    await setInvidiousCompatEnabled(body.enabled);
    return c.json({ enabled: body.enabled });
  });

  api.post("/invidious/tokens", async (c) => {
    const userId = currentUserId(c);
    if (await isChildUser(userId)) return c.json({ error: "not allowed" }, 403);
    const body = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({})) as { label?: unknown };
    try {
      const created = await createClientToken(userId, body.label);
      c.header("Cache-Control", "private, no-store");
      return c.json(created, 201);
    } catch (error) {
      if (error instanceof ClientTokenError) return c.json({ error: error.message }, error.status);
      throw error;
    }
  });

  api.delete("/invidious/tokens/:id", async (c) => {
    return await revokeClientToken(currentUserId(c), c.req.param("id")) ? c.json({ ok: true }) : c.json({ error: "not found" }, 404);
  });
}
