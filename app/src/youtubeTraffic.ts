import { AsyncLocalStorage } from "node:async_hooks";
import { getSetting, setSetting } from "./db";
import { log } from "./logger";
import { YouTubeRefusalError, youtubeRefusalGate } from "./youtubeRateLimit";

/**
 * Adaptive budget for every request this instance sends to YouTube.
 *
 * All traffic leaves one egress address, and YouTube answers too much of it
 * with HTTP 429 or a bot challenge. The governor counts every request by kind
 * and outcome, learns a sustainable rate (additive increase while YouTube
 * answers, multiplicative decrease on a refusal, capped below the rate that
 * was last refused) and paces background work through a token bucket.
 * Interactive requests never wait: they spend the same budget, so background
 * jobs yield whenever somebody is using the app.
 */

export const YOUTUBE_TRAFFIC_KINDS = ["rss", "page", "api", "shorts", "oembed", "ytdlp"] as const;
export type YouTubeTrafficKind = (typeof YOUTUBE_TRAFFIC_KINDS)[number];
export type YouTubeTrafficPriority = "interactive" | "background";
export type YouTubeTrafficOutcome = "ok" | "refused" | "error";

const MINUTE_MS = 60_000;
const BUCKET_MS = 5 * MINUTE_MS;
const HISTORY_MS = 24 * 60 * MINUTE_MS;
const OBSERVATION_MS = 5 * MINUTE_MS;
export const YOUTUBE_TRAFFIC_LIMITS = { min: 4, initial: 30, max: 240 } as const;
const DECREASE_FACTOR = 0.5;
const CEILING_MARGIN = 0.8;
/** Background work may use this share of the budget; the rest stays free for requests users trigger. */
export const BACKGROUND_BUDGET_SHARE = 0.8;
const BACKGROUND_COST = 1 / BACKGROUND_BUDGET_SHARE;
const CEILING_TTL_MS = 6 * 60 * MINUTE_MS;
const DECREASE_COOLDOWN_MS = MINUTE_MS;
const INCREASE_QUIET_MS = 2 * MINUTE_MS;
const MAX_EVENTS = 100;
const STATE_KEY = "youtube_traffic_state";
const PERSIST_DELAY_MS = 15_000;

interface OutcomeCounts { ok: number; refused: number; errors: number }
const outcomeKey = (outcome: YouTubeTrafficOutcome): keyof OutcomeCounts => outcome === "error" ? "errors" : outcome;

export interface YouTubeTrafficBucket {
  start: number;
  interactive: number;
  background: number;
  ok: number;
  refused: number;
  errors: number;
  /** Total time background requests waited for the budget. */
  waitMs: number;
  /** Learned rate (requests/minute) at the end of the bucket. */
  rate: number;
  kinds: Partial<Record<YouTubeTrafficKind, OutcomeCounts>>;
}

export interface YouTubeTrafficEvent {
  at: number;
  type: "reduced" | "raised";
  kind: YouTubeTrafficKind | null;
  priority: YouTubeTrafficPriority | null;
  /** Requests per minute actually sent during the five minutes before. */
  observedPerMinute: number;
  rateBefore: number;
  rateAfter: number;
}

interface RecentRequest { at: number; outcome: YouTubeTrafficOutcome; background: boolean }

interface PersistedState {
  rate: number;
  ceiling: { perMinute: number; at: number } | null;
  lastRefusalAt: number | null;
  buckets: YouTubeTrafficBucket[];
  events: YouTubeTrafficEvent[];
}

const priorityContext = new AsyncLocalStorage<YouTubeTrafficPriority>();

/** Run scheduler work so every YouTube request it causes is paced as background. */
export function runAsBackgroundYouTubeTraffic<T>(work: () => T): T {
  return priorityContext.run("background", work);
}

export function currentYouTubeTrafficPriority(): YouTubeTrafficPriority {
  return priorityContext.getStore() ?? "interactive";
}

export function youtubeTrafficKindForUrl(url: string | URL): YouTubeTrafficKind {
  const path = typeof url === "string" ? url : url.href;
  if (path.includes("/feeds/videos.xml")) return "rss";
  if (path.includes("/oembed")) return "oembed";
  if (path.includes("/shorts/")) return "shorts";
  if (path.includes("/youtubei/")) return "api";
  return "page";
}

const emptyCounts = (): OutcomeCounts => ({ ok: 0, refused: 0, errors: 0 });

export class YouTubeTrafficGovernor {
  private rate: number = YOUTUBE_TRAFFIC_LIMITS.initial;
  private ceiling: { perMinute: number; at: number } | null = null;
  private lastRefusalAt: number | null = null;
  private lastDecreaseAt = 0;
  private lastIncreaseAt = 0;
  private tokens = 0;
  private refilledAt: number;
  private waiting = 0;
  private buckets: YouTubeTrafficBucket[] = [];
  private events: YouTubeTrafficEvent[] = [];
  private recent: RecentRequest[] = [];
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly persist: ((state: PersistedState) => void) | null = null,
    // Read on first use: this module can load before the settings cache exists.
    private restore: (() => PersistedState | null) | null = null,
  ) {
    this.refilledAt = now();
    this.tokens = this.capacity();
  }

  private hydrate() {
    if (!this.restore) return;
    const restored = this.restore();
    this.restore = null;
    if (!restored) return;
    const now = this.now();
    this.rate = clampRate(restored.rate);
    this.ceiling = restored.ceiling;
    this.lastRefusalAt = restored.lastRefusalAt;
    this.buckets = [...restored.buckets.filter((bucket) => bucket.start > now - HISTORY_MS), ...this.buckets];
    this.events = [...restored.events, ...this.events].slice(-MAX_EVENTS);
    this.tokens = Math.min(this.tokens, this.capacity());
  }

  /** Requests per minute the background budget currently allows. */
  get ratePerMinute(): number {
    this.hydrate();
    return this.rate;
  }

  private capacity(): number {
    // At most ten seconds of budget at once: bursts are what YouTube punishes.
    return Math.max(BACKGROUND_COST, this.rate / 6);
  }

  private refill() {
    this.hydrate();
    const now = this.now();
    this.tokens = Math.min(this.capacity(), this.tokens + ((now - this.refilledAt) / MINUTE_MS) * this.rate);
    this.refilledAt = now;
  }

  /**
   * Take one request from the budget. Background callers pay more per request,
   * so they never use the share kept for interactive work; they wait for it and
   * fail fast while YouTube refuses this address. Interactive callers never wait.
   * RSS feeds are not what YouTube refuses (watch-page and player bot checks
   * are), so they keep spending the budget while the refusal pause is active.
   */
  async acquire(priority: YouTubeTrafficPriority = currentYouTubeTrafficPriority(), kind?: YouTubeTrafficKind): Promise<void> {
    if (priority === "interactive") {
      this.refill();
      this.tokens = Math.max(-this.rate, this.tokens - 1);
      return;
    }
    const started = this.now();
    this.waiting++;
    try {
      for (;;) {
        const retryAt = youtubeRefusalGate.nextRetryAt();
        if (kind !== "rss" && retryAt > this.now()) throw new YouTubeRefusalError(retryAt);
        this.refill();
        if (this.tokens >= BACKGROUND_COST) {
          this.tokens -= BACKGROUND_COST;
          break;
        }
        // Waiting background work must not keep the process alive on its own.
        await new Promise((resolve) => setTimeout(resolve, Math.max(50, Math.ceil(((BACKGROUND_COST - this.tokens) / this.rate) * MINUTE_MS))).unref());
      }
    } finally {
      this.waiting--;
    }
    const waited = this.now() - started;
    if (waited > 0) this.bucket(this.now()).waitMs += waited;
  }

  record(kind: YouTubeTrafficKind, outcome: YouTubeTrafficOutcome, priority: YouTubeTrafficPriority = currentYouTubeTrafficPriority()) {
    this.hydrate();
    const now = this.now();
    const bucket = this.bucket(now);
    bucket[priority] += 1;
    bucket[outcomeKey(outcome)] += 1;
    const counts = bucket.kinds[kind] ??= emptyCounts();
    counts[outcomeKey(outcome)] += 1;
    this.recent.push({ at: now, outcome, background: priority === "background" });
    this.recent = this.recent.filter((entry) => entry.at > now - OBSERVATION_MS);
    if (outcome === "refused") this.decrease(kind, priority, now);
    else if (outcome === "ok") this.maybeIncrease(now);
    bucket.rate = this.rate;
    this.schedulePersist();
  }

  /** A response first counted as answered turned out to be a refusal (bot challenge page). */
  reclassifyAsRefused(kind: YouTubeTrafficKind, priority: YouTubeTrafficPriority) {
    const now = this.now();
    const bucket = this.bucket(now);
    const counts = bucket.kinds[kind];
    if (bucket.ok > 0) bucket.ok -= 1;
    if (counts && counts.ok > 0) counts.ok -= 1;
    bucket[priority] = Math.max(0, bucket[priority] - 1);
    const last = this.recent.findLast((entry) => entry.outcome === "ok");
    if (last) this.recent.splice(this.recent.lastIndexOf(last), 1);
    this.record(kind, "refused", priority);
  }

  private observedPerMinute(now: number): number {
    const window = this.recent.filter((entry) => entry.at > now - OBSERVATION_MS);
    if (window.length === 0) return 0;
    const span = Math.max(MINUTE_MS, now - Math.min(...window.map((entry) => entry.at)));
    return Math.round((window.length / span) * MINUTE_MS * 10) / 10;
  }

  private activeCeiling(now: number) {
    if (this.ceiling && now - this.ceiling.at > CEILING_TTL_MS) this.ceiling = null;
    return this.ceiling;
  }

  private decrease(kind: YouTubeTrafficKind, priority: YouTubeTrafficPriority, now: number) {
    this.lastRefusalAt = now;
    // One refusal episode usually rejects several requests already in flight.
    if (now - this.lastDecreaseAt < DECREASE_COOLDOWN_MS) return;
    this.lastDecreaseAt = now;
    const observed = this.observedPerMinute(now);
    const before = this.rate;
    const reference = observed > 0 ? Math.min(before, observed) : before;
    this.rate = clampRate(Math.floor(reference * DECREASE_FACTOR));
    const ceiling = Math.max(YOUTUBE_TRAFFIC_LIMITS.min, observed || before);
    const current = this.activeCeiling(now);
    this.ceiling = { perMinute: current ? Math.min(current.perMinute, ceiling) : ceiling, at: now };
    this.tokens = Math.min(this.tokens, 0);
    this.pushEvent({ at: now, type: "reduced", kind, priority, observedPerMinute: observed, rateBefore: before, rateAfter: this.rate });
    log.warn("youtube.traffic_reduced", { kind, priority, observedPerMinute: observed, rateBefore: before, rateAfter: this.rate });
  }

  private maybeIncrease(now: number) {
    if (now - this.lastIncreaseAt < MINUTE_MS) return;
    if (this.lastRefusalAt !== null && now - this.lastRefusalAt < INCREASE_QUIET_MS) return;
    const lastMinute = this.recent.filter((entry) => entry.at > now - MINUTE_MS);
    if (lastMinute.some((entry) => entry.outcome === "refused")) return;
    // Raise only under demand: background waiting or most of the budget in use.
    const demand = this.waiting > 0 || lastMinute.length >= this.rate * 0.7;
    if (!demand) return;
    const ceiling = this.activeCeiling(now);
    const cap = ceiling ? Math.max(YOUTUBE_TRAFFIC_LIMITS.min, Math.floor(ceiling.perMinute * CEILING_MARGIN)) : YOUTUBE_TRAFFIC_LIMITS.max;
    const next = clampRate(Math.min(cap, this.rate + Math.max(1, Math.round(this.rate * 0.05))));
    this.lastIncreaseAt = now;
    if (next <= this.rate) return;
    const before = this.rate;
    this.rate = next;
    // Record a raise only when it crosses a visible step, keeping the event list readable.
    if (Math.floor(next / 10) !== Math.floor(before / 10)) {
      this.pushEvent({ at: now, type: "raised", kind: null, priority: null, observedPerMinute: this.observedPerMinute(now), rateBefore: before, rateAfter: next });
    }
  }

  private pushEvent(event: YouTubeTrafficEvent) {
    this.events.push(event);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
  }

  private bucket(now: number): YouTubeTrafficBucket {
    const start = now - (now % BUCKET_MS);
    const last = this.buckets.at(-1);
    if (last?.start === start) return last;
    const bucket: YouTubeTrafficBucket = { start, interactive: 0, background: 0, ok: 0, refused: 0, errors: 0, waitMs: 0, rate: this.rate, kinds: {} };
    this.buckets.push(bucket);
    while (this.buckets.length > 0 && this.buckets[0].start <= now - HISTORY_MS) this.buckets.shift();
    return bucket;
  }

  private state(): PersistedState {
    return { rate: this.rate, ceiling: this.ceiling, lastRefusalAt: this.lastRefusalAt, buckets: this.buckets, events: this.events };
  }

  private schedulePersist() {
    if (!this.persist || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persist?.(this.state());
    }, PERSIST_DELAY_MS);
    this.persistTimer.unref?.();
  }

  snapshot() {
    const now = this.now();
    this.refill();
    const sum = (since: number) => {
      const totals = { requests: 0, interactive: 0, background: 0, ok: 0, refused: 0, errors: 0 };
      for (const bucket of this.buckets) {
        if (bucket.start + BUCKET_MS <= since) continue;
        totals.interactive += bucket.interactive;
        totals.background += bucket.background;
        totals.ok += bucket.ok;
        totals.refused += bucket.refused;
        totals.errors += bucket.errors;
      }
      totals.requests = totals.interactive + totals.background;
      return totals;
    };
    const byKind = Object.fromEntries(YOUTUBE_TRAFFIC_KINDS.map((kind) => {
      const counts = emptyCounts();
      for (const bucket of this.buckets) {
        const entry = bucket.kinds[kind];
        if (!entry) continue;
        counts.ok += entry.ok;
        counts.refused += entry.refused;
        counts.errors += entry.errors;
      }
      return [kind, { ...counts, requests: counts.ok + counts.refused + counts.errors }];
    }));
    const ceiling = this.activeCeiling(now);
    const retryAt = youtubeRefusalGate.nextRetryAt();
    return {
      now,
      ratePerMinute: this.rate,
      limits: YOUTUBE_TRAFFIC_LIMITS,
      ceiling: ceiling ? { perMinute: ceiling.perMinute, at: ceiling.at, expiresAt: ceiling.at + CEILING_TTL_MS } : null,
      observedPerMinute: this.observedPerMinute(now),
      backgroundWaiting: this.waiting,
      paused: retryAt > now ? { retryAt } : null,
      lastRefusalAt: this.lastRefusalAt,
      bucketMs: BUCKET_MS,
      lastHour: sum(now - 60 * MINUTE_MS),
      lastDay: sum(now - HISTORY_MS),
      byKind,
      buckets: this.buckets.map(({ kinds: _kinds, ...bucket }) => bucket),
      events: [...this.events].reverse(),
    };
  }
}

function clampRate(value: number): number {
  return Math.min(YOUTUBE_TRAFFIC_LIMITS.max, Math.max(YOUTUBE_TRAFFIC_LIMITS.min, Number.isFinite(value) ? Math.round(value) : YOUTUBE_TRAFFIC_LIMITS.initial));
}

function restoreState(): PersistedState | null {
  try {
    const raw = getSetting(STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      rate: Number(parsed.rate),
      ceiling: parsed.ceiling && Number.isFinite(parsed.ceiling.perMinute) && Number.isFinite(parsed.ceiling.at) ? parsed.ceiling : null,
      lastRefusalAt: Number.isFinite(parsed.lastRefusalAt) ? Number(parsed.lastRefusalAt) : null,
      buckets: Array.isArray(parsed.buckets) ? parsed.buckets : [],
      events: Array.isArray(parsed.events) ? parsed.events : [],
    };
  } catch (error) {
    log.warn("youtube.traffic_restore_failed", { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export const youtubeTraffic = new YouTubeTrafficGovernor(
  Date.now,
  // SQLite writes throw synchronously (e.g. a database closed at shutdown); route both paths to the warning.
  (state) => { Promise.resolve().then(() => setSetting(STATE_KEY, JSON.stringify(state))).catch((error) => log.warn("youtube.traffic_persist_failed", { error: error instanceof Error ? error.message : String(error) })); },
  restoreState,
);

const responseKinds = new WeakMap<Response, { kind: YouTubeTrafficKind; priority: YouTubeTrafficPriority }>();

/** Count a finished HTTP exchange with YouTube. */
export function recordYouTubeResponse(response: Response, kind: YouTubeTrafficKind, priority: YouTubeTrafficPriority) {
  const outcome: YouTubeTrafficOutcome = response.status === 429 ? "refused" : response.status >= 500 ? "error" : "ok";
  youtubeTraffic.record(kind, outcome, priority);
  if (outcome === "ok") responseKinds.set(response, { kind, priority });
}

/** A body turned out to be YouTube's bot challenge: count the request as refused. */
export function markYouTubeResponseRefused(response: Response) {
  const entry = responseKinds.get(response);
  if (!entry) return;
  responseKinds.delete(response);
  youtubeTraffic.reclassifyAsRefused(entry.kind, entry.priority);
}

const YTDLP_REFUSAL = /http error 429|too many requests|confirm you(?:'|’)re not a bot|sign in to confirm/i;

/** Count one yt-dlp run, which talks to YouTube on its own. */
export function recordYtdlpRun(exitCode: number | null, stderr: string) {
  youtubeTraffic.record("ytdlp", exitCode === 0 ? "ok" : YTDLP_REFUSAL.test(stderr) ? "refused" : "error");
}

/** Wrap a library call to YouTube (innertube client) with budget and accounting. */
export async function trackYouTubeCall<T>(kind: YouTubeTrafficKind, call: () => Promise<T>, isRefusal: (error: unknown) => boolean): Promise<T> {
  const priority = currentYouTubeTrafficPriority();
  await youtubeTraffic.acquire(priority);
  try {
    const result = await call();
    youtubeTraffic.record(kind, "ok", priority);
    return result;
  } catch (error) {
    youtubeTraffic.record(kind, isRefusal(error) ? "refused" : "error", priority);
    throw error;
  }
}
