import { randomBytes } from "node:crypto";
import { database } from "../../database";

/** Machine-bound override. When set it wins over the administrator's saved choice, like `TZ`. */
export const INVIDIOUS_COMPAT_ENV = "YTZERO_INVIDIOUS_COMPAT";

/** `true`/`false` when the environment decides, `null` when the administrator does. */
export function invidiousCompatEnvironment(environment: Record<string, string | undefined> = process.env): boolean | null {
  const raw = environment[INVIDIOUS_COMPAT_ENV]?.trim().toLowerCase();
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") return true;
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false;
  return null;
}

/** Whether this server answers the Invidious API at all. Off until an administrator or the environment opens it. */
export async function invidiousCompatEnabled(environment: Record<string, string | undefined> = process.env): Promise<boolean> {
  const forced = invidiousCompatEnvironment(environment);
  if (forced !== null) return forced;
  const row = await database.prepare("SELECT enabled FROM invidious_compat_policy WHERE singleton = 1").get<{ enabled: number }>();
  return row?.enabled === 1;
}

export async function setInvidiousCompatEnabled(enabled: boolean): Promise<void> {
  await database.prepare(
    `INSERT INTO invidious_compat_policy (singleton, enabled) VALUES (1, ?)
     ON CONFLICT(singleton) DO UPDATE SET enabled = excluded.enabled, updated_at = ?`,
  ).run(enabled ? 1 : 0, new Date().toISOString().slice(0, 19).replace("T", " "));
}

let signingSecret: Promise<string> | null = null;

/**
 * The key that signs media and caption links, minted once and kept in the
 * database so every replica and every restart agrees on it. The conditional
 * update makes two first requests converge on a single key.
 */
export function compatSigningSecret(): Promise<string> {
  signingSecret ??= (async () => {
    const read = () => database.prepare("SELECT signing_secret FROM invidious_compat_policy WHERE singleton = 1")
      .get<{ signing_secret: string }>();
    const existing = (await read())?.signing_secret;
    if (existing) return existing;
    await database.prepare(
      "INSERT INTO invidious_compat_policy (singleton, enabled) VALUES (1, 0) ON CONFLICT(singleton) DO NOTHING",
    ).run();
    await database.prepare("UPDATE invidious_compat_policy SET signing_secret = ? WHERE singleton = 1 AND signing_secret = ''")
      .run(randomBytes(32).toString("hex"));
    return (await read())!.signing_secret;
  })().catch((error) => { signingSecret = null; throw error; });
  return signingSecret;
}
