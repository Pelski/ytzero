-- Invidious-compatible API (third-party clients such as Yattee and Clipious).
--
-- Instance-local security state, never part of a portable backup: the policy
-- row holds the default-off administrator switch and the key that signs media
-- links, and each token row holds only the SHA-256 digest of a client token
-- (the token itself is shown once, at creation). An exact stopped-instance
-- backup preserves both; no portable section reads them.
CREATE TABLE IF NOT EXISTS invidious_compat_policy (
  singleton      INTEGER PRIMARY KEY CHECK (singleton = 1),
  enabled        INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  signing_secret TEXT NOT NULL DEFAULT '',
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO invidious_compat_policy(singleton, enabled) VALUES(1, 0);

CREATE TABLE IF NOT EXISTS invidious_client_tokens (
  id           TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        TEXT NOT NULL DEFAULT '',
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_invidious_client_tokens_user ON invidious_client_tokens(user_id, created_at DESC);
