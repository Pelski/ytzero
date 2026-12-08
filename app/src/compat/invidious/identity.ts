import type { Context } from "hono";
import { AUTH_SESSION_COOKIE, authMethod, resolveProxyUser, validateSession } from "../../auth";
import { database } from "../../database";
import { isChildUser } from "../../childTime";
import { bearerSessionToken } from "../../deviceSessionAuth";
import { profileUsername } from "../../profileCredentials";
import { authenticateClientToken, looksLikeClientToken } from "./tokens";

/**
 * Who is asking, on every route a client browses with.
 *
 * Three identities are accepted, strongest claim first:
 *  1. a per-profile client token, presented the ways Invidious clients do:
 *     HTTP Basic (profile name or login name + token), `Bearer ytz_…`, or the
 *     `SID` cookie set by the dialect's `/login`;
 *  2. a session the existing application authentication already issued
 *     (cookie, device bearer session, trusted-proxy header);
 *  3. nothing at all, only when the instance runs with authentication method
 *     "none" — the same openness the rest of the application has.
 *
 * Child profiles never get through: this API serves a library without the
 * local-only, hidden-live and time limits the application enforces for them.
 */
export interface CompatIdentity {
  userId: number;
  /** Only a client token may change state; cookie identities are exposed to cross-site requests. */
  via: "token" | "app";
}

function cookies(header: string | undefined): Record<string, string> {
  const jar: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (!key) continue;
    const raw = rest.join("=");
    try { jar[key] = decodeURIComponent(raw); } catch { jar[key] = raw; }
  }
  return jar;
}

export function basicCredentials(header: string | undefined | null): { name: string; secret: string } | null {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec((header ?? "").trim());
  if (!match) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon < 0) return null;
  return { name: decoded.slice(0, colon), secret: decoded.slice(colon + 1) };
}

async function profileMatchesName(userId: number, name: string): Promise<boolean> {
  const wanted = name.trim().toLowerCase();
  const row = await database.prepare("SELECT name, username FROM users WHERE id = ?").get<{ name: string; username: string | null }>(userId);
  if (!row) return false;
  return [row.name, profileUsername(row.name, userId), row.username ?? ""].some((candidate) => candidate.toLowerCase() === wanted);
}

/** The profile a token authenticates, or null. With Basic the name has to belong to that profile too. */
export async function profileForClientCredentials(name: string | null, token: string | null | undefined): Promise<number | null> {
  const userId = await authenticateClientToken(token);
  if (userId === null) return null;
  if (name !== null && name.trim() !== "" && !await profileMatchesName(userId, name)) return null;
  return userId;
}

async function profileFromTokenRequest(c: Context): Promise<number | null> {
  const authorization = c.req.header("authorization") ?? "";
  const basic = basicCredentials(authorization);
  if (basic && looksLikeClientToken(basic.secret)) return profileForClientCredentials(basic.name, basic.secret);
  const bearer = /^Bearer\s+(\S+)$/i.exec(authorization.trim())?.[1];
  if (looksLikeClientToken(bearer)) return profileForClientCredentials(null, bearer);
  const sid = cookies(c.req.header("cookie")).SID;
  if (looksLikeClientToken(sid)) return profileForClientCredentials(null, sid);
  return null;
}

async function cookieProfile(jar: Record<string, string>): Promise<number | null> {
  const raw = Number(jar.ytzero_profile);
  if (Number.isInteger(raw) && raw > 0 && await database.prepare("SELECT 1 FROM users WHERE id = ?").get(raw)) return raw;
  return (await database.prepare("SELECT id FROM users ORDER BY sort_order ASC, id ASC LIMIT 1").get<{ id: number }>())?.id ?? null;
}

/**
 * Mirrors the API router's identity resolution for the sessions it can issue.
 * A device bearer session comes first, as in the router: native apps send no
 * cookies, so the profile it was paired with lives on the session itself.
 */
async function profileFromApplicationAuth(c: Context): Promise<number | null> {
  const method = authMethod();
  const jar = cookies(c.req.header("cookie"));
  const bearer = bearerSessionToken(c.req.header("authorization"));
  if (bearer) {
    const session = await validateSession(bearer, { renew: true });
    if (!session) return null;
    return session.user_id ?? (session.scope === "account" ? await cookieProfile(jar) : null);
  }
  if (method === "none") return cookieProfile(jar);
  if (method === "proxy_header") return (await resolveProxyUser(c)) || null;
  const session = await validateSession(jar[AUTH_SESSION_COOKIE]);
  if (!session) return null;
  if (session.scope === "account") return await cookieProfile(jar);
  return session.user_id ?? null;
}

export async function resolveIdentity(c: Context): Promise<CompatIdentity | null> {
  const byToken = await profileFromTokenRequest(c);
  const userId = byToken ?? await profileFromApplicationAuth(c);
  if (userId === null || userId <= 0 || await isChildUser(userId)) return null;
  return { userId, via: byToken === null ? "app" : "token" };
}

/** The refusal, shaped so a client knows to ask its user for credentials. */
export function unauthorized(): Response {
  return new Response(JSON.stringify({ error: "unauthorised" }), {
    status: 401,
    headers: { "Content-Type": "application/json", "WWW-Authenticate": 'Basic realm="YT Zero", charset="UTF-8"' },
  });
}
