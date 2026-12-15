const { api } = await import("../src/routes");
const { AUTH_SESSION_COOKIE, createSession } = await import("../src/auth");
const { database } = await import("../src/database");
const { getSetting, setSetting } = await import("../src/db");
const { createClientAddressResolver, requestFromTrustedProxy } = await import("../src/clientAddress");

const PASSWORD = "profile-password-1";
const PIN = "123456";
const passwordHash = await Bun.password.hash(PASSWORD);

interface CallOptions {
  method?: string;
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
  peer?: string;
}

async function call(path: string, options: CallOptions = {}) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.cookie) headers.Cookie = options.cookie;
  const response = await api.request(
    `http://localhost${path}`,
    { method: options.method ?? "GET", headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) },
    options.peer ? { requestIP: () => ({ address: options.peer }) } : undefined,
  );
  const text = await response.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: response.status, text, json, cookies: response.headers.getSetCookie(), location: response.headers.get("location") };
}

const failures: string[] = [];
const check = (name: string, ok: boolean) => {
  if (!ok) failures.push(name);
};

async function profile(name: string, flags: { child?: boolean; admin?: boolean } = {}): Promise<number> {
  const row = await database.prepare(
    "INSERT INTO users (name, avatar_color, sort_order, portable_uuid, is_child, is_admin, username, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
  ).get<{ id: number }>(name, "#7c5cff", 1, crypto.randomUUID(), flags.child ? 1 : 0, flags.admin ? 1 : 0, name.toLowerCase(), passwordHash);
  return row!.id;
}
const sessionCookie = async (userId: number | null, scope: "account" | "profile" = "profile", role: string | null = null) =>
  `${AUTH_SESSION_COOKIE}=${await createSession(userId, scope, false, role)}`;
const sessionRow = (cookie: string) => database.prepare("SELECT user_id, scope, permission_group_uuid FROM auth_sessions WHERE token = ?")
  .get<{ user_id: number | null; scope: string; permission_group_uuid: string | null }>(cookie.split("=")[1]!.split(";")[0]!);
const userCount = async () => (await database.prepare("SELECT COUNT(*) AS n FROM users").get<{ n: number }>())!.n;

await database.prepare("UPDATE users SET username = 'owner', password_hash = ? WHERE id = 1").run(passwordHash);
const adultId = await profile("Adult");
const otherAdultId = await profile("Other");
const delegatedId = await profile("Delegated", { admin: true });
const childId = await profile("Kid", { child: true });

await setSetting("auth_oidc_client_secret", "OIDC-SECRET-VALUE");
await setSetting("auth_shared_password_hash", passwordHash);
await setSetting("auth_method", "per_profile");

const owner = await sessionCookie(1);
const adult = await sessionCookie(adultId);
const delegated = await sessionCookie(delegatedId);
const child = await sessionCookie(childId);

// ---- the permission guard sees the same path the router matched ----
const usersBefore = await userCount();
const encodedCreate = await call("/%70rofiles", { method: "POST", body: { name: "Smuggled" }, cookie: child });
check("percent-encoded path skips the permission guard", encodedCreate.status === 403 && await userCount() === usersBefore);
const encodedSeparator = await call("/videos/..%2Fdb%2Fytzero/download", { method: "DELETE", cookie: adult });
check("encoded path separator reaches a handler", encodedSeparator.status === 400);

// ---- authentication settings are owner-only ----
for (const [who, cookie] of [["child", child], ["delegated admin", delegated], ["owner", owner]] as const) {
  const settings = await call("/settings", { cookie });
  check(`GET /settings exposes authentication settings to ${who}`,
    settings.status === 200 && !Object.keys(settings.json.settings).some((key) => key.startsWith("auth_")) && !settings.text.includes("OIDC-SECRET-VALUE") && !settings.text.includes(passwordHash));
}
const adminAuthWrite = await call("/settings", { method: "PUT", body: { auth_method: "none" }, cookie: delegated });
check("delegated admin changes the login method through /settings", adminAuthWrite.status === 403 && getSetting("auth_method") === "per_profile");
const adminAppName = await call("/settings", { method: "PUT", body: { app_name: "Household" }, cookie: delegated });
check("delegated admin keeps ordinary app-wide settings", adminAppName.status === 200 && getSetting("app_name") === "Household");
const adminMigration = await call("/database/migration/sqlite-to-postgres", { method: "POST", body: { target_url: "postgres://attacker.invalid/x" }, cookie: delegated });
check("delegated admin starts a database migration", adminMigration.status === 403);

// ---- an inactive OIDC configuration is not a login path ----
await setSetting("auth_oidc_issuer", "https://idp.invalid");
await setSetting("auth_oidc_client_id", "client");
await database.prepare("INSERT INTO auth_flows (id, value, user_id, nonce, expires_at) VALUES ('oidc-flow', ?, NULL, 'n', '2099-01-01 00:00:00')")
  .run(`oidc:${JSON.stringify({ codeVerifier: "v", state: "s" })}`);
const inactiveCallback = await call("/auth/oidc/callback?code=x&state=s", { cookie: "ytzero_oidc_flow=oidc-flow" });
check("OIDC callback runs while another method is active",
  inactiveCallback.location === "/?auth_error=oidc" && inactiveCallback.cookies.every((cookie) => !cookie.startsWith(`${AUTH_SESSION_COOKIE}=`) || cookie.includes("Max-Age=0"))
  && Boolean(await database.prepare("SELECT 1 FROM auth_flows WHERE id = 'oidc-flow'").get()));

// ---- household-wide sessions do not survive into a profile-bound method ----
const household = await sessionCookie(null, "account");
check("stale household session reaches the API", (await call("/settings", { cookie: `${household}; ytzero_profile=1` })).status === 401);
check("stale household session is reported as signed in", (await call("/auth/status", { cookie: `${household}; ytzero_profile=1` })).json?.authenticated === false);
check("stale household session works as a bearer token",
  (await call("/settings", { headers: { Authorization: `Bearer ${household.split("=")[1]}` } })).status === 401);
const pairedDevice = await sessionCookie(adultId, "account");
check("account session with a profile picks another profile by cookie",
  (await call("/profiles", { cookie: `${pairedDevice}; ytzero_profile=1` })).json?.active_id === adultId);

// ---- state-changing requests are only accepted from the app's own pages ----
const lock = (headers: Record<string, string>, cookie = owner) => call("/child-lock/lock", { method: "POST", cookie, headers });
check("cross-site request by fetch metadata", (await lock({ "Sec-Fetch-Site": "cross-site" })).json?.code === "cross_site_request");
check("same-site sibling origin request", (await lock({ "Sec-Fetch-Site": "same-site" })).status === 403);
check("same-origin request refused", (await lock({ "Sec-Fetch-Site": "same-origin" })).status === 200);
check("foreign Origin without fetch metadata", (await lock({ Origin: "https://evil.example" })).status === 403);
check("opaque Origin without fetch metadata", (await lock({ Origin: "null" })).status === 403);
check("own Origin refused", (await lock({ Origin: "http://localhost" })).status === 200);
check("forwarded host Origin refused", (await lock({ Origin: "https://tube.example", "X-Forwarded-Host": "tube.example" })).status === 200);
check("UI marker refused", (await lock({ Origin: "https://tube.example", "X-YTZero-Client": "1" })).status === 200);
check("request without Origin refused", (await lock({})).status === 200);
check("bearer request treated as cross-site",
  (await call("/child-lock/lock", { method: "POST", headers: { Origin: "https://evil.example", Authorization: `Bearer ${owner.split("=")[1]}` } })).status === 200);
check("cross-site read refused", (await call("/settings", { cookie: owner, headers: { "Sec-Fetch-Site": "cross-site" } })).status === 200);

// ---- cookies issued over HTTPS are Secure ----
const httpsLogin = await call("/auth/password/login", { method: "POST", body: { username: "owner", password: PASSWORD }, headers: { "X-Forwarded-Proto": "https" } });
check("HTTPS login cookies lack Secure", httpsLogin.status === 200 && httpsLogin.cookies.length >= 2 && httpsLogin.cookies.every((cookie) => /;\s*Secure/i.test(cookie)));
const httpLogin = await call("/auth/password/login", { method: "POST", body: { username: "owner", password: PASSWORD } });
check("HTTP login cookies marked Secure", httpLogin.status === 200 && httpLogin.cookies.every((cookie) => !/;\s*Secure/i.test(cookie)));
check("unknown username accepted", (await call("/auth/password/login", { method: "POST", body: { username: "nobody", password: PASSWORD } })).status === 401);

// ---- a paired device keeps the approver's externally mapped role ----
const mappedRole = await sessionCookie(otherAdultId, "profile", "role-from-idp");
const deviceCode = await call("/auth/device/code", { method: "POST", body: { device_name: "TV" } });
await call("/auth/device/authorize", { method: "POST", body: { user_code: deviceCode.json?.user_code }, cookie: mappedRole });
const deviceToken = await call("/auth/device/token", { method: "POST", body: { device_code: deviceCode.json?.device_code } });
check("device session drops the mapped role",
  (await sessionRow(`x=${deviceToken.json?.access_token}`))?.permission_group_uuid === "role-from-idp");

// ---- changing a password signs the old sessions out ----
const adultSecond = await sessionCookie(adultId);
const passwordChange = await call("/auth/profile/password", { method: "PUT", body: { current_password: PASSWORD, new_password: "a-new-password-2" }, cookie: adult });
check("password change keeps other sessions", passwordChange.status === 200 && await sessionRow(adultSecond) === null && await sessionRow(adult) !== null);
const regenerated = await call(`/auth/per-profile/credentials/${adultId}`, { method: "POST", body: {}, cookie: owner });
check("credential regeneration keeps sessions", regenerated.status === 200 && await sessionRow(adult) === null && await sessionRow(pairedDevice) === null && await sessionRow(owner) !== null);

// ---- Child Lock PIN guessing is limited per profile ----
await setSetting("child_lock_pin_hash", await Bun.password.hash(PIN));
await setSetting("child_lock_enabled", "1");
const guesser = await sessionCookie(otherAdultId);
const guesses: number[] = [];
for (let attempt = 0; attempt < 5; attempt++) guesses.push((await call("/child-lock/unlock", { method: "POST", body: { pin: "000000" }, cookie: guesser })).status);
const afterLimit = await call("/child-lock/unlock", { method: "POST", body: { pin: PIN }, cookie: guesser });
check("unlimited Child Lock PIN guesses", guesses.every((status) => status === 401) && afterLimit.status === 429);
const unlocked = await call("/child-lock/unlock", { method: "POST", body: { pin: PIN }, cookie: delegated });
const unlockCookie = unlocked.cookies.find((cookie) => cookie.startsWith("ytzero_child_lock="))?.split(";")[0];
check("another profile is locked out by someone else's guesses", unlocked.status === 200 && Boolean(unlockCookie));
const lockSessions = async () => (await database.prepare("SELECT COUNT(*) AS n FROM child_lock_sessions").get<{ n: number }>())!.n;
const logout = await call("/auth/logout", { method: "POST", cookie: `${delegated}; ${unlockCookie}` });
check("logout keeps the Child Lock unlocked",
  logout.status === 200 && await lockSessions() === 0 && logout.cookies.some((cookie) => cookie.startsWith("ytzero_child_lock=;")) && logout.cookies.some((cookie) => cookie.startsWith(`${AUTH_SESSION_COOKIE}=;`)));

// ---- a child cannot remove its own restrictions by deleting the profile ----
const childDelete = await call(`/profiles/${childId}`, { method: "DELETE", body: {}, cookie: child });
check("child deletes its own profile", childDelete.status === 403 && Boolean(await database.prepare("SELECT 1 FROM users WHERE id = ?").get(childId)));

// ---- "hide other profiles" is enforced by the server ----
await setSetting("auth_hide_other_profiles", "1");
const visibleTo = async (cookie: string) => ((await call("/profiles", { cookie })).json?.profiles ?? []).map((entry: { id: number }) => entry.id).sort((a: number, b: number) => a - b);
const parent = await sessionCookie(otherAdultId);
check("hidden profiles listed to a parent", JSON.stringify(await visibleTo(parent)) === JSON.stringify([otherAdultId, childId].sort((a, b) => a - b)));
check("hidden profiles listed to a child", JSON.stringify(await visibleTo(child)) === JSON.stringify([childId]));
check("admin loses the full profile list", (await visibleTo(owner)).length === await userCount());
await setSetting("auth_hide_other_profiles", "0");

// ---- switching the login method starts sessions over ----
await setSetting("auth_method", "shared");
const sharedOwner = `${await sessionCookie(null, "account")}; ytzero_profile=1`;
const sharedMember = await sessionCookie(null, "account");
check("profile passkey registered while profiles are not bound to a login",
  (await call("/auth/passkey/register/options", { method: "POST", body: { target: "self" }, cookie: `${sharedMember}; ytzero_profile=1` })).status === 409);
await database.prepare("INSERT INTO webauthn_credentials (user_id, credential_id, public_key, counter) VALUES (?, 'planted', ?, 0)").run(1, Buffer.from([1, 2, 3]));
await database.prepare("INSERT INTO webauthn_credentials (user_id, credential_id, public_key, counter) VALUES (NULL, 'shared', ?, 0)").run(Buffer.from([1, 2, 3]));
const activation = await call("/auth/method", { method: "POST", body: { method: "per_profile" }, cookie: sharedOwner });
const ownerRow = await sessionRow(sharedOwner);
check("method change keeps other sessions", activation.status === 200 && await sessionRow(sharedMember) === null);
check("method change signs the owner out", ownerRow?.scope === "profile" && ownerRow.user_id === 1 && (await call("/auth/config", { cookie: sharedOwner })).status === 200);
const passkeys = await database.prepare("SELECT credential_id FROM webauthn_credentials ORDER BY credential_id").all<{ credential_id: string }>();
check("untrusted profile passkeys survive the switch to per-profile login", JSON.stringify(passkeys.map((row) => row.credential_id)) === JSON.stringify(["shared"]));

// ---- the proxy identity header is only believed from a trusted proxy ----
await database.prepare("UPDATE users SET proxy_match = 'owner' WHERE id = 1").run();
await setSetting("auth_method", "proxy_header");
check("proxy header from a public peer", (await call("/settings", { headers: { "Remote-User": "owner" }, peer: "203.0.113.9" })).status === 401);
check("proxy header from a private proxy refused", (await call("/settings", { headers: { "Remote-User": "owner" }, peer: "172.18.0.2" })).status === 200);
const strict = createClientAddressResolver("10.0.0.5");
const context = (address?: string) => ({
  env: address ? { requestIP: () => ({ address }) } : undefined,
  req: { raw: new Request("http://localhost/"), header: () => undefined },
});
check("explicit trusted proxy list",
  requestFromTrustedProxy(context("10.0.0.5"), strict) && !requestFromTrustedProxy(context("192.168.1.7"), strict) && !requestFromTrustedProxy(context("203.0.113.9"), strict) && requestFromTrustedProxy(context(), strict));

if (failures.length) throw new Error(`auth hardening assertions failed: ${failures.join("; ")}`);
