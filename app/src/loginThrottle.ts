/**
 * Slows password guessing. Failed sign-ins are counted per client address and
 * username, and per address across all usernames, within a window; past the
 * limit the address waits out the window. Callers record the attempt as a
 * failure before verifying anything and refund it on success, so parallel
 * guesses cannot outrun the limit. State is in memory: a restart forgets it,
 * which only shortens a lockout.
 */
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_FAILURES_PER_USERNAME = 5;
export const LOGIN_FAILURES_PER_ADDRESS = 20;
const MAX_TRACKED = 10_000;
const MAX_USERNAME_CHARS = 256;

type Entry = { failures: number; windowStart: number };

export function createLoginThrottle(now: () => number = Date.now) {
  // Insertion order is window-start order (a key is only re-inserted after it
  // expired), so expired entries are always at the front.
  const entries = new Map<string, Entry>();
  // Keys are fixed-size digests: a huge username must not be retained in memory.
  const digest = (value: string) => new Bun.CryptoHasher("sha256").update(value).digest("hex");
  const userKey = (address: string, username: string) => `u:${digest(`${address}\0${username.trim().toLowerCase().slice(0, MAX_USERNAME_CHARS)}`)}`;
  const addressKey = (address: string) => `a:${digest(address)}`;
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
    /** Seconds this address must wait before trying this username, or 0. */
    retryAfter: (address: string, username: string) => Math.max(
      wait(current(userKey(address, username)), LOGIN_FAILURES_PER_USERNAME),
      wait(current(addressKey(address)), LOGIN_FAILURES_PER_ADDRESS),
    ),
    /** Tracked entries (for tests). */
    size: () => entries.size,
    /** Count an attempt; call before verifying credentials. */
    fail: (address: string, username: string) => { count(userKey(address, username)); count(addressKey(address)); },
    /** A verified sign-in: forget the username's failures and give back the attempt counted against the address. */
    succeed: (address: string, username: string) => { entries.delete(userKey(address, username)); refund(addressKey(address)); },
  };
}

export const loginThrottle = createLoginThrottle();
