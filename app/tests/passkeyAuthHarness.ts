const { api } = await import("../src/routes");
const { AUTH_SESSION_COOKIE, createSession } = await import("../src/auth");
const { database } = await import("../src/database");
const { setSetting } = await import("../src/db");

const ORIGIN = "http://localhost";
const encoder = new TextEncoder();

// ---- minimal CBOR + software authenticator (attestation "none", ES256) ----
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};
const cborHead = (major: number, length: number) =>
  length < 24 ? new Uint8Array([major << 5 | length]) : new Uint8Array([major << 5 | 24, length]);
function cbor(value: unknown): Uint8Array {
  if (typeof value === "number") return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  if (typeof value === "string") {
    const bytes = encoder.encode(value);
    return concat(cborHead(3, bytes.length), bytes);
  }
  if (value instanceof Uint8Array) return concat(value.length < 256 ? cborHead(2, value.length) : new Uint8Array([0x59, value.length >> 8, value.length & 255]), value);
  if (value instanceof Map) return concat(cborHead(5, value.size), ...[...value].flatMap(([key, item]) => [cbor(key), cbor(item)]));
  throw new Error("unsupported CBOR value");
}
const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const sha256 = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
function derSignature(raw: Uint8Array) {
  const integer = (bytes: Uint8Array) => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start++;
    let trimmed = bytes.slice(start);
    if (trimmed[0]! & 0x80) trimmed = concat(new Uint8Array([0]), trimmed);
    return concat(new Uint8Array([2, trimmed.length]), trimmed);
  };
  const body = concat(integer(raw.slice(0, 32)), integer(raw.slice(32)));
  return concat(new Uint8Array([0x30, body.length]), body);
}

async function authenticator() {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  const coseKey = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, publicKey.slice(1, 33)], [-3, publicKey.slice(33)]]));
  let counter = 0;
  return {
    id: base64url(credentialId),
    async register(options: any) {
      const clientData = encoder.encode(JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin: ORIGIN, crossOrigin: false }));
      const rpHash = await sha256(encoder.encode(options.rp?.id ?? options.rpId ?? "localhost"));
      const authData = concat(rpHash, new Uint8Array([0x45, 0, 0, 0, 0]), new Uint8Array(16), new Uint8Array([0, credentialId.length]), credentialId, coseKey);
      const attestation = cbor(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
      return {
        id: base64url(credentialId), rawId: base64url(credentialId), type: "public-key", clientExtensionResults: {},
        response: { clientDataJSON: base64url(clientData), attestationObject: base64url(attestation), transports: ["internal"] },
      };
    },
    async assert(options: any) {
      counter++;
      const clientData = encoder.encode(JSON.stringify({ type: "webauthn.get", challenge: options.challenge, origin: ORIGIN, crossOrigin: false }));
      const authData = concat(await sha256(encoder.encode(options.rpId ?? "localhost")), new Uint8Array([0x05, 0, 0, 0, counter]));
      const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, concat(authData, await sha256(clientData))));
      return {
        id: base64url(credentialId), rawId: base64url(credentialId), type: "public-key", clientExtensionResults: {},
        response: { clientDataJSON: base64url(clientData), authenticatorData: base64url(authData), signature: base64url(derSignature(signature)) },
      };
    },
  };
}

async function post(path: string, body: unknown, cookie?: string) {
  const headers: Record<string, string> = { Origin: ORIGIN, "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  const response = await api.request(`http://localhost${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  return { status: response.status, json: await response.json().catch(() => null) as any, setCookie: response.headers.get("set-cookie") ?? "" };
}
const credentialCount = async () =>
  (await database.prepare("SELECT COUNT(*) AS n FROM webauthn_credentials").get<{ n: number }>())!.n;
async function login(key: Awaited<ReturnType<typeof authenticator>>) {
  const options = await post("/auth/passkey/login/options", {});
  if (options.status !== 200) return options;
  return post("/auth/passkey/login/verify", { flowId: options.json.flowId, response: await key.assert(options.json.options) });
}

const failures: string[] = [];
const check = (name: string, ok: boolean) => {
  if (!ok) failures.push(name);
};

const second = await database.prepare("INSERT INTO users (name, avatar_color, sort_order, portable_uuid) VALUES (?, ?, ?, ?) RETURNING id")
  .get<{ id: number }>("Kid", "#7c5cff", 1, crypto.randomUUID());
const secondId = second!.id;

await setSetting("auth_method", "shared");
await setSetting("auth_shared_username", "family");
await setSetting("auth_shared_password_hash", await Bun.password.hash("owner-strong-password"));

// 1. A public login challenge cannot be redeemed to register a credential.
const attacker = await authenticator();
const loginFlow = await post("/auth/passkey/login/options", {});
const injected = await post("/auth/passkey/register/verify", {
  flowId: loginFlow.json?.flowId,
  response: await attacker.register(loginFlow.json?.options ?? {}),
  label: "attacker",
});
check("login flow redeemed for registration", injected.status !== 200 && await credentialCount() === 0);
check("injected credential signs in", (await login(attacker)).status !== 200);

// 2. A shared registration flow issued to the owner cannot be finished by an unauthenticated request.
const ownerCookie = `${AUTH_SESSION_COOKIE}=${await createSession(null, "account")}; ytzero_profile=1`;
const ownerFlow = await post("/auth/passkey/register/options", { target: "shared" }, ownerCookie);
const hijacked = await post("/auth/passkey/register/verify", { flowId: ownerFlow.json?.flowId, response: await attacker.register(ownerFlow.json?.options ?? {}) });
check("unauthenticated request finishes owner registration", ownerFlow.status === 200 && hijacked.status === 403 && await credentialCount() === 0);

// 3. The owner still registers and signs in with a shared passkey.
const shared = await authenticator();
const sharedFlow = await post("/auth/passkey/register/options", { target: "shared" }, ownerCookie);
const sharedRegistered = await post("/auth/passkey/register/verify", { flowId: sharedFlow.json?.flowId, response: await shared.register(sharedFlow.json?.options), label: "owner" }, ownerCookie);
const sharedRow = await database.prepare("SELECT user_id FROM webauthn_credentials WHERE credential_id = ?").get<{ user_id: number | null }>(shared.id);
check("owner registers shared passkey", sharedRegistered.status === 200 && sharedRow?.user_id === null);
const sharedLogin = await login(shared);
check("shared passkey signs in under shared login", sharedLogin.status === 200 && sharedLogin.setCookie.startsWith(`${AUTH_SESSION_COOKIE}=`));

// 4. Profile registration is bound to the profile that started it.
await setSetting("auth_method", "per_profile");
const kid = await authenticator();
const kidCookie = `${AUTH_SESSION_COOKIE}=${await createSession(secondId, "profile")}`;
const primaryProfileCookie = `${AUTH_SESSION_COOKIE}=${await createSession(1, "profile")}`;
const stolenFlow = await post("/auth/passkey/register/options", { target: "self" }, kidCookie);
const stolen = await post("/auth/passkey/register/verify", { flowId: stolenFlow.json?.flowId, response: await attacker.register(stolenFlow.json?.options ?? {}) }, primaryProfileCookie);
check("another profile finishes a profile registration", stolenFlow.status === 200 && stolen.status === 403);
const kidFlow = await post("/auth/passkey/register/options", { target: "self" }, kidCookie);
const kidRegistered = await post("/auth/passkey/register/verify", { flowId: kidFlow.json?.flowId, response: await kid.register(kidFlow.json?.options) }, kidCookie);
check("profile registers its own passkey", kidRegistered.status === 200);

// 5. Login accepts only credentials in scope for the active method.
const kidLogin = await login(kid);
check("profile passkey signs in under per-profile login", kidLogin.status === 200 && kidLogin.json?.active_id === secondId);
check("shared passkey signs in under per-profile login", (await login(shared)).status !== 200);
await setSetting("auth_method", "shared");
check("profile passkey signs in under shared login", (await login(kid)).status !== 200);
await setSetting("auth_method", "per_profile");
const pendingFlow = await post("/auth/passkey/login/options", {});
await setSetting("auth_method", "oidc");
const disabledLogin = await post("/auth/passkey/login/verify", { flowId: pendingFlow.json?.flowId, response: await kid.assert(pendingFlow.json?.options) });
check("passkey signs in after passkey login is disabled", disabledLogin.status !== 200 && !disabledLogin.setCookie.includes(AUTH_SESSION_COOKIE));

if (failures.length) throw new Error(`passkey authentication assertions failed: ${failures.join("; ")}`);
