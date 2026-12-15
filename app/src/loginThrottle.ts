/**
 * Slows password guessing. Failed sign-ins are counted per client address and
 * username, per address across all usernames, and per connected peer, within a
 * window; past a limit the caller waits out the window. The client address may
 * come from a forwarded header, which a client behind a trusted (by default:
 * any private) peer can choose freely, so the peer itself is counted too: that
 * is the one address a client cannot pick, and its higher limit leaves room for
 * a reverse proxy that carries every user. Callers record the attempt as a
 * failure before verifying anything and refund it on success, so parallel
 * guesses cannot outrun the limit. State is in memory: a restart forgets it,
 * which only shortens a lockout.
 */
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_FAILURES_PER_USERNAME = 5;
export const LOGIN_FAILURES_PER_ADDRESS = 20;
export const LOGIN_FAILURES_PER_PEER = 100;
const MAX_TRACKED = 10_000;
const MAX_USERNAME_CHARS = 256;

type Entry = { failures: number; windowStart: number };
export interface ThrottleLimits { perUsername: number; perAddress: number; perPeer: number }

export function createLoginThrottle(
  now: () => number = Date.now,
  limits: ThrottleLimits = { perUsername: LOGIN_FAILURES_PER_USERNAME, perAddress: LOGIN_FAILURES_PER_ADDRESS, perPeer: LOGIN_FAILURES_PER_PEER },
) {
  // Insertion order is window-start order (a key is only re-inserted after it
  // expired), so expired entries are always at the front.
  const entries = new Map<string, Entry>();
  // Keys are fixed-size digests: a huge username must not be retained in memory.
  const digest = (value: string) => new Bun.CryptoHasher("sha256").update(value).digest("hex");
  const userKey = (address: string, username: string) => `u:${digest(`${address}\0${username.trim().toLowerCase().slice(0, MAX_USERNAME_CHARS)}`)}`;
  const addressKey = (address: string) => `a:${digest(address)}`;
  const peerKey = (peer: string) => `p:${digest(peer)}`;
  const prune = () => {
    for (const [key, entry] of entries) {
      if (now() - entry.windowStart < LOGIN_WINDOW_MS) break;
      entries.delete(key);
    }
  };
  const current = (key: string): Entry | null => {
    const entry = entries.get(key);
    if (!entry) return null;
    if (now() - entry.windowStart >= LOGIN_WINDOW_MS) { entries.delete(key); return null; }
    return entry;
  };
  const wait = (entry: Entry | null, limit: number) =>
    entry && entry.failures >= limit ? Math.max(1, Math.ceil((entry.windowStart + LOGIN_WINDOW_MS - now()) / 1000)) : 0;
  const count = (key: string) => {
    const entry = current(key);
    if (entry) { entry.failures += 1; return; }
    prune();
    if (entries.size >= MAX_TRACKED) entries.delete(entries.keys().next().value!);
    entries.set(key, { failures: 1, windowStart: now() });
  };
  const refund = (key: string) => {
    const entry = current(key);
    if (!entry) return;
    if (entry.failures > 1) entry.failures -= 1; else entries.delete(key);
  };
  return {
    /** Seconds this caller must wait before trying this username, or 0. */
    retryAfter: (address: string, username: string, peer?: string) => Math.max(
      wait(current(userKey(address, username)), limits.perUsername),
      wait(current(addressKey(address)), limits.perAddress),
      peer ? wait(current(peerKey(peer)), limits.perPeer) : 0,
    ),
    /** Tracked entries (for tests). */
    size: () => entries.size,
    /** Count an attempt; call before verifying credentials. */
    fail: (address: string, username: string, peer?: string) => {
      count(userKey(address, username));
      count(addressKey(address));
      if (peer) count(peerKey(peer));
    },
    /** A verified sign-in: forget the username's failures and give back the attempt counted against the address and peer. */
    succeed: (address: string, username: string, peer?: string) => {
      entries.delete(userKey(address, username));
      refund(addressKey(address));
      if (peer) refund(peerKey(peer));
    },
  };
}

export const loginThrottle = createLoginThrottle();
