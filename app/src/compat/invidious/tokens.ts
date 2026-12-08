import { createHash, randomBytes, randomUUID } from "node:crypto";
import { database } from "../../database";
import { log } from "../../logger";

/**
 * Per-profile client tokens for third-party apps.
 *
 * A token is generated for one profile, returned once in the creation
 * response, and stored only as a SHA-256 digest. It carries 256 random bits, so
 * a digest lookup is both sufficient and constant-time with respect to the
 * secret. Tokens are individually revocable and never appear in logs, settings,
 * backups or later responses.
 */
export const TOKEN_PATTERN = /^ytz_[0-9a-f]{64}$/;
export const MAX_TOKENS_PER_PROFILE = 10;
export const MAX_TOKEN_LABEL_LENGTH = 60;
const LAST_USED_GRANULARITY_MS = 60_000;

export interface ClientTokenSummary {
  id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
}

export class ClientTokenError extends Error {
  constructor(readonly status: 400 | 409, message: string) {
    super(message);
  }
}

export function looksLikeClientToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export function hashClientToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function timestamp(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 19).replace("T", " ");
}

export async function listClientTokens(userId: number): Promise<ClientTokenSummary[]> {
  return await database.prepare(
    "SELECT id, label, created_at, last_used_at FROM invidious_client_tokens WHERE user_id = ? ORDER BY created_at DESC, id",
  ).all<ClientTokenSummary>(userId);
}

/** Generates a token. The returned secret exists nowhere else and is never retrievable again. */
export async function createClientToken(userId: number, label: unknown): Promise<ClientTokenSummary & { token: string }> {
  const cleaned = typeof label === "string" ? label.trim().replace(/\s+/g, " ").slice(0, MAX_TOKEN_LABEL_LENGTH) : "";
  const count = await database.prepare("SELECT COUNT(*) AS count FROM invidious_client_tokens WHERE user_id = ?")
    .get<{ count: number }>(userId);
  if (Number(count?.count ?? 0) >= MAX_TOKENS_PER_PROFILE) throw new ClientTokenError(409, "token limit reached");
  const token = `ytz_${randomBytes(32).toString("hex")}`;
  const id = randomUUID();
  const createdAt = timestamp();
  await database.prepare(
    "INSERT INTO invidious_client_tokens (id, user_id, label, token_hash, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(id, userId, cleaned, hashClientToken(token), createdAt);
  log.info("invidious.token_created", { userId, tokenId: id });
  return { id, label: cleaned, created_at: createdAt, last_used_at: null, token };
}

export async function revokeClientToken(userId: number, id: string): Promise<boolean> {
  const result = await database.prepare("DELETE FROM invidious_client_tokens WHERE id = ? AND user_id = ?").run(id, userId);
  if (result.changes > 0) log.info("invidious.token_revoked", { userId, tokenId: id });
  return result.changes > 0;
}

/** The profile a presented token belongs to, or null for anything unknown, malformed or revoked. */
export async function authenticateClientToken(token: string | null | undefined, now = Date.now()): Promise<number | null> {
  if (!looksLikeClientToken(token)) return null;
  const row = await database.prepare("SELECT id, user_id, last_used_at FROM invidious_client_tokens WHERE token_hash = ?")
    .get<{ id: string; user_id: number; last_used_at: string | null }>(hashClientToken(token));
  if (!row) return null;
  const last = row.last_used_at ? Date.parse(`${row.last_used_at.replace(" ", "T")}Z`) : 0;
  // Recording every request would turn each page of a feed into a write.
  if (!Number.isFinite(last) || now - last >= LAST_USED_GRANULARITY_MS) {
    await database.prepare("UPDATE invidious_client_tokens SET last_used_at = ? WHERE id = ?").run(timestamp(now), row.id);
  }
  return Number(row.user_id);
}
