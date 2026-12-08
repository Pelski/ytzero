import type { Context } from "hono";
import { hasPermission } from "../../accessControl";
import { canDelegateProfileAdmins, isChildLockEnabled } from "../../adminAuthority";
import { requestOrigin } from "../../auth";
import { database } from "../../database";
import { beginMutation, maintenanceStatus } from "../../maintenance";
import { resolveIdentity, unauthorized, type CompatIdentity } from "./identity";

export type IdentityHandler = (c: Context, identity: CompatIdentity) => Response | Promise<Response>;

/** Every browsing route begins by asking who is asking; a client without credentials is told to supply them. */
export function authenticated(handler: IdentityHandler) {
  return async (c: Context): Promise<Response> => {
    const identity = await resolveIdentity(c);
    return identity ? handler(c, identity) : unauthorized();
  };
}

/**
 * State-changing routes accept only a client token: a cookie identity can be
 * driven by a cross-site request. They also wait out a restore or database
 * migration, which hold the application's exclusive write lease.
 */
export function authenticatedByToken(handler: IdentityHandler) {
  return authenticated(async (c, identity) => {
    if (identity.via !== "token") return unauthorized();
    if (!sameOrigin(c)) return c.json({ error: "cross-site request refused" }, 403);
    const release = beginMutation();
    if (!release) {
      c.header("Retry-After", "2");
      return c.json({ error: "maintenance in progress", maintenance: maintenanceStatus() }, 503);
    }
    try {
      return await handler(c, identity);
    } finally {
      release();
    }
  });
}

/** The administrator authority the web interface grants: the primary profile, or a delegated profile administrator where delegation applies. */
async function isAdministrator(userId: number): Promise<boolean> {
  const primary = await database.prepare("SELECT id FROM users ORDER BY id ASC LIMIT 1").get<{ id: number }>();
  if (primary?.id === userId) return true;
  if (!canDelegateProfileAdmins()) return false;
  return (await database.prepare("SELECT is_admin FROM users WHERE id = ?").get<{ is_admin: number }>(userId))?.is_admin === 1;
}

/**
 * Following and unfollowing are the web interface's `channels` mutations, so
 * they answer to the same gates: the profile's permission, and the Child Lock,
 * which a token client can never have unlocked. Administrators pass both.
 */
export function channelMutation(handler: IdentityHandler) {
  return authenticatedByToken(async (c, identity) => {
    if (!await isAdministrator(identity.userId)) {
      if (!await hasPermission(identity.userId, "channels")) return c.json({ error: "admin only" }, 403);
      if (isChildLockEnabled()) return c.json({ error: "settings locked" }, 423);
    }
    return handler(c, identity);
  });
}

/**
 * Native clients send no `Origin`; a browser always does, so one pointing
 * elsewhere is a cross-site page riding a cookie the app set at sign-in.
 */
export function sameOrigin(c: Context): boolean {
  const origin = c.req.header("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(requestOrigin(c)).host;
  } catch {
    return false;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
