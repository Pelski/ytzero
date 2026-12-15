const { api } = await import("../src/routes");
const { db, setSetting } = await import("../src/db");
const { AUTH_SESSION_COOKIE, createSession, resolveMappedOidcProfile } = await import("../src/auth");

const ISSUER = "https://id.example.test/realms/lab";
setSetting("auth_method", "oidc");
setSetting("auth_oidc_mode", "mapped");
setSetting("auth_oidc_claim", "email");
setSetting("auth_oidc_issuer", ISSUER);
setSetting("auth_oidc_autocreate", "0");
db.prepare("UPDATE users SET oidc_subject = ? WHERE id = 1").run("admin@household.example");
const jamieId = (db.prepare("INSERT INTO users (name, avatar_color, oidc_subject, sort_order, portable_uuid) VALUES (?, ?, ?, ?, ?) RETURNING id")
  .get("Jamie", "#7c5cff", "jamie@household.example", 1, crypto.randomUUID()) as { id: number }).id;
const ownerCookie = `${AUTH_SESSION_COOKIE}=${await createSession(1, "profile")}`;

const failures: string[] = [];
const check = (name: string, ok: boolean) => {
  if (!ok) failures.push(name);
};
const identity = (sub: string, email: string | undefined, emailVerified: unknown, iss = ISSUER) =>
  ({ iss, sub, ...(email === undefined ? {} : { email }), ...(emailVerified === undefined ? {} : { email_verified: emailVerified }) });
async function signIn(claims: Record<string, unknown>): Promise<number | string> {
  try {
    return await resolveMappedOidcProfile(claims);
  } catch (error) {
    return (error as Error).message;
  }
}
const binding = (id: number) => db.prepare("SELECT oidc_issuer, oidc_sub FROM users WHERE id = ?").get(id) as { oidc_issuer: string | null; oidc_sub: string | null };
async function send(path: string, method: string, body: unknown) {
  return api.request(`http://localhost${path}`, {
    method,
    headers: { Cookie: ownerCookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// The owner signs in first and binds the primary profile.
check("owner signs in", await signIn(identity("alice", "admin@household.example", true)) === 1);
check("owner binding stored", binding(1).oidc_issuer === ISSUER && binding(1).oidc_sub === "alice");

// An unverified or unattested email never selects a profile.
check("unverified email selects a profile", typeof await signIn(identity("mallory", "jamie@household.example", false)) === "string");
check("email without email_verified selects a profile", typeof await signIn(identity("mallory", "jamie@household.example", undefined)) === "string");
check("rejected login binds a profile", binding(jamieId).oidc_sub === null);

// The owner changes their IdP email; their profile follows the subject.
check("owner keeps profile after changing email", await signIn(identity("alice", "alice@new-provider.example", true)) === 1);

// Another identity presenting the freed owner address cannot take the bound profile,
// whether verified, with different letter case, or from another issuer with the same subject.
check("verified address takes bound profile", typeof await signIn(identity("mallory", "admin@household.example", true)) === "string");
check("address case variant takes bound profile", typeof await signIn(identity("mallory", "Admin@Household.Example", true)) === "string");
check("same subject from another issuer takes bound profile", typeof await signIn(identity("alice", "admin@household.example", true, "https://evil.example.test")) === "string");

// A non-email claim does not require email verification.
setSetting("auth_oidc_claim", "employee_id");
db.prepare("UPDATE users SET oidc_subject = ? WHERE id = ?").run("E-42", jamieId);
check("custom claim selects unbound profile", await signIn({ iss: ISSUER, sub: "jamie", employee_id: "E-42" }) === jamieId);
setSetting("auth_oidc_claim", "email");

// Re-saving the same mapping keeps bindings; changing a mapping releases only that profile.
const unchanged = await send("/auth/config", "PUT", { profiles: [{ id: 1, oidc_subject: "admin@household.example" }] });
check("unchanged mapping keeps binding", unchanged.status === 200 && binding(1).oidc_sub === "alice");
const remapped = await send("/profiles/1", "PATCH", { oidc_identity: "owner@new-provider.example" });
check("remapping releases binding", remapped.status === 200 && binding(1).oidc_sub === null && binding(jamieId).oidc_sub === "jamie");
check("released identity loses profile", typeof await signIn(identity("alice", "alice@new-provider.example", true)) === "string");
check("new identity claims remapped profile", await signIn(identity("owner", "owner@new-provider.example", true)) === 1);

// Changing the issuer releases every binding; keeping it does not.
await send("/auth/config", "PUT", { oidc: { issuer: ISSUER } });
check("unchanged issuer keeps bindings", binding(1).oidc_sub === "owner");
await send("/auth/config", "PUT", { oidc: { issuer: "https://new-id.example.test" } });
check("issuer change releases bindings", binding(1).oidc_sub === null && binding(jamieId).oidc_sub === null);

// Auto-created profiles are bound to their creator.
setSetting("auth_oidc_autocreate", "1");
const created = await signIn(identity("newcomer", "newcomer@household.example", "true"));
check("auto-create binds new profile", typeof created === "number" && binding(created).oidc_sub === "newcomer");
check("auto-created profile follows subject", await signIn(identity("newcomer", "renamed@household.example", true)) === created);
check("auto-create refuses unverified email", typeof await signIn(identity("stranger", "stranger@household.example", false)) === "string");

db.close();
if (failures.length) throw new Error(`OIDC identity binding assertions failed: ${failures.join("; ")}`);
