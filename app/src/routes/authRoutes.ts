import type { Context, Hono } from "hono";
import { database } from "../database";
import { getSetting, setSetting } from "../db";
import { log } from "../logger";
import { anonymousFlowRetryAfter } from "../authFlowLimit";
import { requestClientAddress, requestPeerAddress } from "../clientAddress";
import { loginThrottle } from "../loginThrottle";
import { generateTemporaryPassword, uniqueProfileUsername } from "../profileCredentials";
import {
  authMethod,
  authSessionCookie,
  clearAuthSessionCookie,
  createSession,
  deletePasskey,
  destroySession,
  hasPasskeys,
  invalidateOidcConfig,
  listPasskeys,
  oidcAuthUrl,
  oidcCallback,
  passkeyLoginOptions,
  passkeyLoginVerify,
  passkeyRegisterOptions,
  passkeyRegisterVerify,
  proxyHeaderValue,
  proxyGroupsHeaderValue,
  releaseOidcIdentityBindings,
  revokeAllSessions,
  revokeProfileSessions,
  mapOidcProfileIdentity,
  requestOrigin,
  resolveProxyUser,
  sharedAuth,
  testOidc,
} from "../auth";
import { accessControlSnapshot } from "../accessControl";
import { externalRoleMappingConfig, type ExternalRoleMappingConfig } from "../externalRoleMappings";
import { registerAuthStatusRoute } from "./authStatusRoute";
import { registerDeviceAuthRoutes } from "./deviceAuthRoutes";

type ApiEnvironment = { Variables: { userId: number; sessionAdmin?: boolean; profileAdmin?: boolean } };
type Api = Hono<ApiEnvironment>;
type ApiContext = Context<ApiEnvironment>;

interface UserRow {
  id: number;
  name: string;
  username: string | null;
  password_hash: string | null;
  oidc_subject: string | null;
  proxy_match: string | null;
}

interface AuthRouteAccess {
  canDelegateProfileAdmins: () => boolean;
  clearChildLockSession: (context: ApiContext) => Promise<void>;
  canSwitchProfiles: () => boolean;
  currentUserId: (context: ApiContext) => number;
  hideOtherProfilesInPicker: () => boolean;
  isAdmin: (context: ApiContext) => boolean;
  isPrimaryUser: (context: ApiContext) => boolean;
  methodLogoutUrl: () => string;
  parseCookies: (header: string | undefined) => Record<string, string>;
  profileCookie: (userId: number) => string;
  sessionToken: (context: ApiContext) => string | undefined;
}

export function registerAuthRoutes(api: Api, access: AuthRouteAccess): void {
  const {
    canDelegateProfileAdmins,
    canSwitchProfiles,
    currentUserId,
    hideOtherProfilesInPicker,
    isAdmin,
    isPrimaryUser,
    methodLogoutUrl,
    parseCookies,
    profileCookie,
    sessionToken,
  } = access;

// ---------- authentication ----------

const OIDC_FLOW_COOKIE = "ytzero_oidc_flow";
registerDeviceAuthRoutes(api, { canSwitchProfiles, currentUserId });
registerAuthStatusRoute(api, { canDelegateProfileAdmins, canSwitchProfiles, hideOtherProfilesInPicker, isAdmin, isPrimaryUser, sessionToken });

api.post("/auth/password/login", async (c) => {
  const method = authMethod();
  const { username, password } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
  if (method !== "shared" && method !== "per_profile") return c.json({ error: "password login not enabled" }, 400);
  const address = requestClientAddress(c);
  const peer = requestPeerAddress(c);
  const name = String(username ?? "");
  const retryAfter = loginThrottle.retryAfter(address, name, peer);
  if (retryAfter > 0) {
    c.header("Retry-After", String(retryAfter));
    return c.json({ error: "too many attempts", code: "login_throttled" }, 429);
  }
  // Counted before any await so parallel guesses cannot slip past the limit; refunded on success.
  loginThrottle.fail(address, name, peer);
  const reject = () => {
    log.warn("auth.login_failed", { method });
    return c.json({ error: "invalid credentials" }, 401);
  };
  const supplied = String(password ?? "");
  if (method === "shared") {
    const expectedUser = sharedAuth.username();
    // Verified even for a wrong username, so both failures take the same time.
    const passwordValid = await sharedAuth.verifyPassword(supplied);
    if ((expectedUser && name !== expectedUser) || !passwordValid) return reject();
    loginThrottle.succeed(address, name, peer);
    c.header("Set-Cookie", authSessionCookie(await createSession(null, "account")));
    log.info("auth.login", { method, scope: "account" });
    return c.json({ ok: true });
  }
  const row = await database.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(name) as UserRow | null;
  const passwordValid = row?.password_hash
    ? await sharedAuth.verifyHash(supplied, row.password_hash)
    : await sharedAuth.verifyDecoy(supplied);
  if (!row || !passwordValid) return reject();
  loginThrottle.succeed(address, name, peer);
  c.header("Set-Cookie", authSessionCookie(await createSession(row.id, "profile")));
  c.header("Set-Cookie", profileCookie(row.id), { append: true });
  log.info("auth.login", { method, scope: "profile", id: row.id });
  return c.json({ ok: true, active_id: row.id });
});

api.post("/auth/passkey/login/options", async (c) => {
  const method = authMethod();
  if (method !== "shared" && method !== "per_profile") return c.json({ error: "not enabled" }, 400);
  if (anonymousFlowRetryAfter(c) > 0) return c.json({ error: "too many attempts", code: "login_throttled" }, 429);
  const { options, flowId } = await passkeyLoginOptions(c, null);
  return c.json({ options, flowId });
});

api.post("/auth/passkey/login/verify", async (c) => {
  const { flowId, response } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
  const { user_id } = await passkeyLoginVerify(c, flowId, response);
  const scope = user_id === null ? "account" : "profile";
  c.header("Set-Cookie", authSessionCookie(await createSession(user_id, scope)));
  if (user_id !== null) c.header("Set-Cookie", profileCookie(user_id), { append: true });
  log.info("auth.login", { method: authMethod(), scope, id: user_id });
  return c.json({ ok: true, active_id: user_id ?? undefined });
});

// Register a passkey. target='shared' (primary only) or 'self' (current profile).
api.post("/auth/passkey/register/options", async (c) => {
  const { target } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
  if (target === "shared") {
    if (!isPrimaryUser(c)) return c.json({ error: "primary only" }, 403);
    const { options, flowId } = await passkeyRegisterOptions(c, null, getSetting("auth_shared_username") || "shared");
    return c.json({ options, flowId });
  }
  const uid = currentUserId(c);
  if (!uid) return c.json({ error: "unauthenticated" }, 401);
  // A profile passkey is only as trustworthy as the session registering it.
  // While any session may pick any profile, it would let one household member
  // sign in as another once logins are bound to profiles.
  if (canSwitchProfiles()) return c.json({ error: "profile passkeys require a login bound to one profile" }, 409);
  const user = await database.prepare("SELECT name FROM users WHERE id = ?").get(uid) as { name: string };
  const { options, flowId } = await passkeyRegisterOptions(c, uid, user.name);
  return c.json({ options, flowId });
});

api.post("/auth/passkey/register/verify", async (c) => {
  const { flowId, response, label } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
  // Same rule as register/options, re-checked for the redeeming request.
  const registered = await passkeyRegisterVerify(c, flowId, response, label, (userId) =>
    userId === null ? isPrimaryUser(c) : currentUserId(c) === userId);
  if (!registered) return c.json({ error: "not allowed" }, 403);
  return c.json({ ok: true });
});

api.delete("/auth/passkey/:id", async (c) => {
  const id = Number(c.req.param("id"));
  // Shared credentials (user_id NULL) are primary-managed; others belong to the owner.
  const cred = await database.prepare("SELECT user_id FROM webauthn_credentials WHERE id = ?").get(id) as { user_id: number | null } | null;
  if (!cred) return c.json({ error: "not found" }, 404);
  if (cred.user_id === null) {
    if (!isPrimaryUser(c)) return c.json({ error: "primary only" }, 403);
  } else if (cred.user_id !== currentUserId(c)) {
    return c.json({ error: "not allowed" }, 403);
  }
  await deletePasskey(id, cred.user_id);
  return c.json({ ok: true });
});

// openid-client wraps low-level failures (e.g. "unsupported operation"); dig into
// the cause chain so the log names the real problem, like the unsupported id_token
// signing alg (Authentik signs with HS256 when no asymmetric signing key is set).
function oidcErrorDetail(e: any): Record<string, unknown> {
  const detail: Record<string, unknown> = { error: e?.message };
  if (e?.code) detail.code = e.code;
  const cause = e?.cause;
  if (cause) {
    detail.cause = cause?.message ?? (typeof cause === "object" ? JSON.stringify(cause) : String(cause));
    if (cause?.cause) detail.detail = typeof cause.cause === "object" ? JSON.stringify(cause.cause) : String(cause.cause);
  }
  return detail;
}

api.get("/auth/oidc/login", async (c) => {
  try {
    if (anonymousFlowRetryAfter(c) > 0) return c.text("Too many sign-in attempts. Try again later.", 429);
    const { url, flowId } = await oidcAuthUrl(c);
    c.header(
      "Set-Cookie",
      `${OIDC_FLOW_COOKIE}=${encodeURIComponent(flowId)}; Path=/; Max-Age=600; SameSite=Lax; HttpOnly`
    );
    return c.redirect(url);
  } catch (e: any) {
    log.error("auth.oidc.login_failed", oidcErrorDetail(e));
    return c.redirect("/?auth_error=oidc");
  }
});

api.get("/auth/oidc/callback", async (c) => {
  try {
    const flowId = parseCookies(c.req.header("cookie"))[OIDC_FLOW_COOKIE];
    const { user_id, mode, is_admin, permission_group_uuid } = await oidcCallback(c, flowId, c.req.url);
    const scope = mode === "gateway" ? "account" : "profile";
    c.header("Set-Cookie", authSessionCookie(await createSession(scope === "account" ? null : user_id, scope, is_admin, permission_group_uuid)));
    if (user_id !== null) c.header("Set-Cookie", profileCookie(user_id), { append: true });
    c.header("Set-Cookie", `${OIDC_FLOW_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly`, { append: true });
    log.info("auth.login", { method: "oidc", scope, id: user_id, admin: is_admin });
    return c.redirect("/");
  } catch (e: any) {
    log.error("auth.oidc.callback_failed", oidcErrorDetail(e));
    return c.redirect("/?auth_error=oidc");
  }
});

api.post("/auth/logout", async (c) => {
  await destroySession(sessionToken(c));
  // The Child Lock unlock belongs to whoever was signed in; the next person
  // using this browser enters the PIN again.
  await access.clearChildLockSession(c);
  c.header("Set-Cookie", clearAuthSessionCookie(), { append: true });
  return c.json({ ok: true, logout_url: methodLogoutUrl() });
});

// ---------- auth configuration (primary profile only) ----------

api.get("/auth/config", async (c) => {
  if (!isPrimaryUser(c)) return c.json({ error: "primary only" }, 403);
  const profileRows = await database.prepare("SELECT * FROM users ORDER BY sort_order ASC, id ASC").all() as UserRow[];
  const profiles = await Promise.all(profileRows.map(async (u) => ({
    id: u.id,
    name: u.name,
    username: u.username ?? "",
    has_password: Boolean(u.password_hash),
    has_passkey: await hasPasskeys(u.id),
    oidc_subject: u.oidc_subject ?? "",
    proxy_match: u.proxy_match ?? "",
  })));
  const accessControl = await accessControlSnapshot();
  return c.json({
    method: authMethod(),
    hide_other_profiles: getSetting("auth_hide_other_profiles") === "1",
    shared: {
      username: sharedAuth.username(),
      password_set: sharedAuth.passwordConfigured(),
      passkeys: await listPasskeys(null),
    },
    oidc: {
      issuer: getSetting("auth_oidc_issuer") || "",
      client_id: getSetting("auth_oidc_client_id") || "",
      client_secret_set: Boolean(getSetting("auth_oidc_client_secret")),
      scopes: getSetting("auth_oidc_scopes") || "openid profile email",
      mode: getSetting("auth_oidc_mode") || "mapped",
      claim: getSetting("auth_oidc_claim") || "preferred_username",
      autocreate: getSetting("auth_oidc_autocreate") === "1",
      logout_url: getSetting("auth_oidc_logout_url") || "",
      groups_claim: getSetting("auth_oidc_groups_claim") || "groups",
      admin_group: getSetting("auth_oidc_admin_group") || "",
      role_mappings: externalRoleMappingConfig("auth_oidc_role_mappings"),
      redirect_uri: `${requestOrigin(c)}/api/auth/oidc/callback`,
    },
    proxy: {
      header: getSetting("auth_proxy_header") || "Remote-User",
      groups_header: getSetting("auth_proxy_groups_header") || "Remote-Groups",
      logout_url: getSetting("auth_proxy_logout_url") || "",
      current_header_value: proxyHeaderValue(c) ?? "",
      current_groups_header_value: proxyGroupsHeaderValue(c) ?? "",
      role_mappings: externalRoleMappingConfig("auth_proxy_role_mappings"),
    },
    roles: accessControl.groups.map((group) => ({ uuid: group.portable_uuid, name: group.name, is_system: group.is_system })),
    profiles,
  });
});

async function validatedRoleMappings(value: unknown): Promise<ExternalRoleMappingConfig | null> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.mappings) || raw.mappings.length > 100) return null;
  const roles = await database.prepare("SELECT portable_uuid FROM permission_groups").all() as Array<{ portable_uuid: string }>;
  const known = new Set(roles.map((role) => role.portable_uuid));
  const seen = new Set<string>();
  const mappings: ExternalRoleMappingConfig["mappings"] = [];
  for (const item of raw.mappings) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const group = typeof (item as any).group === "string" ? (item as any).group.trim() : "";
    const role_uuid = typeof (item as any).role_uuid === "string" ? (item as any).role_uuid.trim() : "";
    if (!group || group.length > 200 || !known.has(role_uuid) || seen.has(group)) return null;
    seen.add(group);
    mappings.push({ group, role_uuid });
  }
  const fallbackRaw = raw.fallback_role_uuid;
  const fallback_role_uuid = fallbackRaw == null || fallbackRaw === "" ? null : typeof fallbackRaw === "string" ? fallbackRaw.trim() : "invalid";
  if (fallback_role_uuid && !known.has(fallback_role_uuid)) return null;
  return { mappings, fallback_role_uuid };
}

api.put("/auth/config", async (c) => {
  if (!isPrimaryUser(c)) return c.json({ error: "primary only" }, 403);
  const body = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
  const oidcRoleMappings = body.oidc?.role_mappings === undefined ? undefined : await validatedRoleMappings(body.oidc.role_mappings);
  const proxyRoleMappings = body.proxy?.role_mappings === undefined ? undefined : await validatedRoleMappings(body.proxy.role_mappings);
  if (oidcRoleMappings === null || proxyRoleMappings === null) return c.json({ error: "invalid external role mappings" }, 400);

  if (body.hide_other_profiles !== undefined) {
    if (typeof body.hide_other_profiles !== "boolean") return c.json({ error: "invalid profile visibility setting" }, 400);
    await setSetting("auth_hide_other_profiles", body.hide_other_profiles ? "1" : "0");
  }

  if (body.shared) {
    if (body.shared.username !== undefined) await setSetting("auth_shared_username", String(body.shared.username));
    if (body.shared.password) await setSetting("auth_shared_password_hash", await sharedAuth.hashPassword(String(body.shared.password)));
    else if (body.shared.password === "") await setSetting("auth_shared_password_hash", "");
    // Everyone who signed in with the previous shared password signs in again.
    if ((body.shared.password || body.shared.password === "") && authMethod() === "shared") await revokeAllSessions(sessionToken(c));
  }

  if (body.oidc) {
    const o = body.oidc;
    const identitySource = () => `${getSetting("auth_oidc_issuer") || ""}\n${getSetting("auth_oidc_mode") || "mapped"}`;
    const previousIdentitySource = identitySource();
    if (o.issuer !== undefined) {
      const issuer = String(o.issuer).trim();
      if (issuer !== (getSetting("auth_oidc_issuer") || "")) await releaseOidcIdentityBindings();
      await setSetting("auth_oidc_issuer", issuer);
    }
    if (o.client_id !== undefined) await setSetting("auth_oidc_client_id", String(o.client_id).trim());
    if (o.client_secret) await setSetting("auth_oidc_client_secret", String(o.client_secret)); // keep existing if not provided
    if (o.scopes !== undefined) await setSetting("auth_oidc_scopes", String(o.scopes));
    if (o.mode !== undefined) await setSetting("auth_oidc_mode", o.mode === "gateway" ? "gateway" : "mapped");
    if (o.claim !== undefined) await setSetting("auth_oidc_claim", String(o.claim));
    if (o.autocreate !== undefined) await setSetting("auth_oidc_autocreate", o.autocreate ? "1" : "0");
    if (o.logout_url !== undefined) await setSetting("auth_oidc_logout_url", String(o.logout_url).trim());
    if (o.groups_claim !== undefined) await setSetting("auth_oidc_groups_claim", String(o.groups_claim).trim() || "groups");
    if (o.admin_group !== undefined) await setSetting("auth_oidc_admin_group", String(o.admin_group).trim());
    if (oidcRoleMappings) await setSetting("auth_oidc_role_mappings", JSON.stringify(oidcRoleMappings));
    invalidateOidcConfig();
    // Existing sessions came from the previous provider or have the previous mode's shape.
    if (authMethod() === "oidc" && identitySource() !== previousIdentitySource) await restartSessions(c);
  }

  if (body.proxy) {
    if (body.proxy.header !== undefined) await setSetting("auth_proxy_header", String(body.proxy.header).trim() || "Remote-User");
    if (body.proxy.groups_header !== undefined) await setSetting("auth_proxy_groups_header", String(body.proxy.groups_header).trim() || "Remote-Groups");
    if (proxyRoleMappings) await setSetting("auth_proxy_role_mappings", JSON.stringify(proxyRoleMappings));
    if (body.proxy.logout_url !== undefined) await setSetting("auth_proxy_logout_url", String(body.proxy.logout_url).trim());
  }

  if (Array.isArray(body.profiles)) {
    for (const p of body.profiles) {
      const id = Number(p.id);
      if (!await database.prepare("SELECT 1 FROM users WHERE id = ?").get(id)) continue;
      if (p.oidc_subject !== undefined) await mapOidcProfileIdentity(id, String(p.oidc_subject).trim() || null);
      if (p.proxy_match !== undefined) await database.prepare("UPDATE users SET proxy_match = ? WHERE id = ?").run(String(p.proxy_match).trim() || null, id);
    }
  }

  return c.json({ ok: true });
});

api.post("/auth/per-profile/credentials/:id", async (c) => {
  if (!isPrimaryUser(c)) return c.json({ error: "primary only" }, 403);
  const targetId = Number(c.req.param("id"));
  if (!Number.isSafeInteger(targetId) || targetId < 1) return c.json({ error: "invalid profile id" }, 400);
  const rows = await database.prepare("SELECT * FROM users ORDER BY sort_order ASC, id ASC").all() as UserRow[];
  const target = rows.find((row) => row.id === targetId);
  if (!target) return c.json({ error: "profile not found" }, 404);
  const used = new Set<string>();
  const prepared = rows.map((row) => {
    const username = uniqueProfileUsername(row.name, used, row.id);
    return { row, username };
  });
  const password = generateTemporaryPassword();
  const passwordHash = await sharedAuth.hashPassword(password);
  await database.transaction(async () => {
    for (const entry of prepared) {
      if (entry.row.id === targetId) await database.prepare("UPDATE users SET username = ?, password_hash = ? WHERE id = ?").run(entry.username, passwordHash, entry.row.id);
      else await database.prepare("UPDATE users SET username = ? WHERE id = ?").run(entry.username, entry.row.id);
    }
  })();
  // The previous password is void; so is every session opened with it.
  await revokeProfileSessions(targetId, sessionToken(c));
  const targetEntry = prepared.find((entry) => entry.row.id === targetId)!;
  log.info("auth.per_profile_credentials_generated", { id: targetId });
  return c.json({
    credential: { id: target.id, name: target.name, username: targetEntry.username, password },
  });
});

api.put("/auth/profile/password", async (c) => {
  if (authMethod() !== "per_profile") return c.json({ error: "per-profile login is not active" }, 400);
  const id = currentUserId(c);
  const row = await database.prepare("SELECT password_hash FROM users WHERE id = ?").get(id) as { password_hash: string | null } | null;
  const { current_password, new_password } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
  if (!row?.password_hash || !(await sharedAuth.verifyHash(String(current_password ?? ""), row.password_hash))) return c.json({ error: "current password is incorrect" }, 401);
  const next = String(new_password ?? "");
  if (next.length < 8 || next.length > 200) return c.json({ error: "new password must contain 8 to 200 characters" }, 400);
  await database.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(await sharedAuth.hashPassword(next), id);
  await revokeProfileSessions(id, sessionToken(c));
  log.info("auth.profile_password_changed", { id });
  return c.json({ ok: true });
});

api.post("/auth/test-oidc", async (c) => {
  if (!isPrimaryUser(c)) return c.json({ error: "primary only" }, 403);
  return c.json(await testOidc());
});

// The per-profile identifier a method maps logins against (null = no mapping).
function mappingField(method: string): "username" | "oidc_subject" | "proxy_match" | null {
  if (method === "per_profile") return "username";
  if (method === "oidc") return (getSetting("auth_oidc_mode") || "mapped") === "mapped" ? "oidc_subject" : null;
  if (method === "proxy_header") return "proxy_match";
  return null;
}

// Every profile must carry the method's identifier (and it must be unique), so an
// admin can't half-configure the mapping and accidentally lock people out.
// `trustProfilePasskeys` is false when they were registered while a session could
// still pick any profile: such a passkey proves nothing about who holds it.
async function validateMapping(method: string, trustProfilePasskeys = true): Promise<{ missing: string[]; duplicates: string[]; credMissing: string[] } | null> {
  const field = mappingField(method);
  if (!field) return null;
  const rows = await database.prepare("SELECT * FROM users ORDER BY sort_order ASC, id ASC").all() as UserRow[];
  const valueOf = (u: UserRow) => String((u as any)[field] ?? "").trim();
  const missing = rows.filter((u) => !valueOf(u)).map((u) => u.name);
  const seen = new Map<string, true>();
  const dups = new Set<string>();
  for (const u of rows) {
    const v = valueOf(u);
    if (!v) continue;
    if (seen.has(v)) dups.add(v);
    else seen.set(v, true);
  }
  // per_profile additionally needs a way to authenticate each profile.
  const credMissing =
    method === "per_profile"
      ? (await Promise.all(rows.map(async (u) => ({ user: u, hasPasskey: await hasPasskeys(u.id) }))))
          .filter(({ user, hasPasskey }) => !user.password_hash && !(trustProfilePasskeys && hasPasskey))
          .map(({ user }) => user.name)
      : [];
  if (missing.length === 0 && dups.size === 0 && credMissing.length === 0) return null;
  return { missing, duplicates: [...dups], credMissing };
}

// After the login method (or the OIDC provider or mode) changes, every earlier
// sign-in is revoked: it was authenticated under different rules. The owner
// making the change keeps their own session, reshaped to what the new method
// issues, so the change itself never signs them out mid-setup.
async function restartSessions(c: ApiContext): Promise<void> {
  const token = sessionToken(c);
  await revokeAllSessions(token);
  if (!token) return;
  if (canSwitchProfiles()) await database.prepare("UPDATE auth_sessions SET scope = 'account' WHERE token = ?").run(token);
  else await database.prepare("UPDATE auth_sessions SET scope = 'profile', user_id = ? WHERE token = ?").run(currentUserId(c), token);
}

// Activate an auth method after validating its prerequisites (anti-lockout).
api.post("/auth/method", async (c) => {
  if (!isPrimaryUser(c)) return c.json({ error: "primary only" }, 403);
  if (sharedAuth.environmentControlled()) return c.json({ error: "authentication method is controlled by YTZERO_AUTH_METHOD" }, 409);
  const { method } = await c.req.json<Record<string, any>>().catch((): Record<string, any> => ({}));
  const valid = ["none", "shared", "per_profile", "oidc", "proxy_header"];
  const previous = authMethod();
  const profilePasskeysTrusted = !canSwitchProfiles();
  if (!valid.includes(method)) return c.json({ error: "invalid method" }, 400);

  if (method === "shared" && !sharedAuth.passwordConfigured() && !await hasPasskeys(null)) {
    return c.json({ error: "set a shared password or passkey first" }, 400);
  }
  if (method === "oidc") {
    const probe = await testOidc();
    if (!probe.ok) return c.json({ error: `OIDC not reachable: ${probe.error}` }, 400);
  }
  if (method === "per_profile") {
    const rows = await database.prepare("SELECT id, name FROM users ORDER BY sort_order ASC, id ASC").all() as Array<{ id: number; name: string }>;
    const used = new Set<string>();
    const usernames = rows.map((row) => ({ id: row.id, username: uniqueProfileUsername(row.name, used, row.id) }));
    const sync = database.transaction(async () => {
      for (const entry of usernames) await database.prepare("UPDATE users SET username = ? WHERE id = ?").run(entry.username, entry.id);
    });
    await sync();
  }
  // per_profile / oidc-mapped / proxy_header: require a complete, unique mapping.
  const m = await validateMapping(method, profilePasskeysTrusted);
  if (m) {
    const parts: string[] = [];
    if (m.missing.length) parts.push(`missing for: ${m.missing.join(", ")}`);
    if (m.credMissing.length) parts.push(`no password for: ${m.credMissing.join(", ")}`);
    if (m.duplicates.length) parts.push(`duplicate values: ${m.duplicates.join(", ")}`);
    return c.json({ error: `incomplete profile mapping — ${parts.join("; ")}`, mapping: m }, 400);
  }

  await setSetting("auth_method", method);
  if (method !== previous) {
    if (method === "per_profile" && !profilePasskeysTrusted) {
      await database.prepare("DELETE FROM webauthn_credentials WHERE user_id IS NOT NULL").run();
    }
    await restartSessions(c);
  }
  log.info("auth.method_changed", { method });
  return c.json({ ok: true });
});
}
