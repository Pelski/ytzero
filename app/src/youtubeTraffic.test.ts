import { afterEach, describe, expect, test } from "bun:test";
import { YouTubeRefusalError, youtubeRefusalGate } from "./youtubeRateLimit";
import { BACKGROUND_BUDGET_SHARE, YOUTUBE_TRAFFIC_LIMITS, YouTubeTrafficGovernor, runAsBackgroundYouTubeTraffic, currentYouTubeTrafficPriority, youtubeTrafficKindForUrl } from "./youtubeTraffic";

const MINUTE = 60_000;

function clock(start = 1_000_000_000_000) {
  let now = start;
  return { now: () => now, advance: (ms: number) => { now += ms; } };
}

afterEach(() => youtubeRefusalGate.answered());

describe("adaptive YouTube traffic governor", () => {
  test("halves the budget below the rate that was refused and caps later growth under it", () => {
    const time = clock();
    const governor = new YouTubeTrafficGovernor(time.now);
    // 60 requests over five minutes: 12 per minute actually sent.
    for (let i = 0; i < 60; i++) {
      governor.record("page", "ok", "background");
      time.advance(5_000);
    }
    const before = governor.ratePerMinute;
    governor.record("page", "refused", "background");
    expect(governor.ratePerMinute).toBe(Math.floor(Math.min(before, 12) / 2));
    // A burst of refusals from the same episode cuts only once.
    governor.record("rss", "refused", "background");
    expect(governor.ratePerMinute).toBe(6);

    const snapshot = governor.snapshot();
    expect(snapshot.ceiling?.perMinute).toBeCloseTo(12, 0);
    expect(snapshot.events[0]).toMatchObject({ type: "reduced", kind: "page", rateBefore: before, rateAfter: 6 });
    expect(snapshot.lastHour.refused).toBe(2);

    // Sustained demand without refusals raises the budget only to 80% of the refused rate.
    time.advance(3 * MINUTE);
    for (let minute = 0; minute < 120; minute++) {
      for (let i = 0; i < 20; i++) governor.record("rss", "ok", "background");
      time.advance(MINUTE);
    }
    expect(governor.ratePerMinute).toBe(Math.floor(12 * 0.8));

    // The cap expires after six hours of quiet operation.
    time.advance(6 * 60 * MINUTE);
    for (let minute = 0; minute < 30; minute++) {
      for (let i = 0; i < 40; i++) governor.record("rss", "ok", "background");
      time.advance(MINUTE);
    }
    expect(governor.ratePerMinute).toBeGreaterThan(Math.floor(12 * 0.8));
    expect(governor.ratePerMinute).toBeLessThanOrEqual(YOUTUBE_TRAFFIC_LIMITS.max);
  });

  test("does not raise the budget without demand", () => {
    const time = clock();
    const governor = new YouTubeTrafficGovernor(time.now);
    for (let minute = 0; minute < 30; minute++) {
      governor.record("rss", "ok", "background");
      time.advance(MINUTE);
    }
    expect(governor.ratePerMinute).toBe(YOUTUBE_TRAFFIC_LIMITS.initial);
  });

  test("a bot challenge counted as answered becomes a refusal", () => {
    const time = clock();
    const governor = new YouTubeTrafficGovernor(time.now);
    governor.record("page", "ok", "interactive");
    governor.reclassifyAsRefused("page", "interactive");
    const { lastHour, byKind } = governor.snapshot();
    expect(lastHour).toMatchObject({ requests: 1, ok: 0, refused: 1, interactive: 1 });
    expect(byKind.page).toMatchObject({ ok: 0, refused: 1 });
    expect(governor.ratePerMinute).toBeLessThan(YOUTUBE_TRAFFIC_LIMITS.initial);
  });

  test("interactive requests never wait; background requests stop while YouTube refuses", async () => {
    const governor = new YouTubeTrafficGovernor();
    const started = Date.now();
    for (let i = 0; i < 50; i++) await governor.acquire("interactive");
    expect(Date.now() - started).toBeLessThan(200);

    youtubeRefusalGate.refused(new Error("429"));
    await expect(governor.acquire("background")).rejects.toBeInstanceOf(YouTubeRefusalError);
    await governor.acquire("interactive");
  });

  test("background RSS requests keep flowing while the refusal pause is active", async () => {
    const governor = new YouTubeTrafficGovernor();
    youtubeRefusalGate.refused(new Error("429"));
    await governor.acquire("background", "rss");
    await expect(governor.acquire("background", "page")).rejects.toBeInstanceOf(YouTubeRefusalError);
    await expect(governor.acquire("background")).rejects.toBeInstanceOf(YouTubeRefusalError);
  });

  test("background work leaves part of the budget for interactive requests", async () => {
    const time = clock();
    const governor = new YouTubeTrafficGovernor(time.now);
    // A full bucket holds ten seconds of the 30/min budget: 5 requests.
    const settled = async (promise: Promise<void>) => Promise.race([promise.then(() => true), Bun.sleep(30).then(() => false)]);
    let immediate = 0;
    while (immediate < 10 && await settled(governor.acquire("background"))) immediate++;
    expect(immediate).toBe(Math.floor(5 * BACKGROUND_BUDGET_SHARE));
  });

  test("restores the learned budget and history on first use", () => {
    const time = clock();
    const start = time.now() - (time.now() % (5 * MINUTE)) - 5 * MINUTE;
    const governor = new YouTubeTrafficGovernor(time.now, null, () => ({
      rate: 11,
      ceiling: { perMinute: 14, at: time.now() - MINUTE },
      lastRefusalAt: time.now() - MINUTE,
      buckets: [{ start, interactive: 2, background: 3, ok: 4, refused: 1, errors: 0, waitMs: 0, rate: 11, kinds: {} }],
      events: [],
    }));
    const snapshot = governor.snapshot();
    expect(snapshot.ratePerMinute).toBe(11);
    expect(snapshot.ceiling?.perMinute).toBe(14);
    expect(snapshot.lastHour).toMatchObject({ requests: 5, ok: 4, refused: 1 });
  });

  test("background context follows timers and classifies request kinds", async () => {
    expect(currentYouTubeTrafficPriority()).toBe("interactive");
    // A real timer on purpose: the point is that async context crosses it.
    const seen = await runAsBackgroundYouTubeTraffic(() => new Promise<string>((resolve) => setTimeout(() => resolve(currentYouTubeTrafficPriority()), 1)));
    expect(seen).toBe("background");
    expect(youtubeTrafficKindForUrl("https://www.youtube.com/feeds/videos.xml?channel_id=UC1")).toBe("rss");
    expect(youtubeTrafficKindForUrl("https://www.youtube.com/youtubei/v1/browse")).toBe("api");
    expect(youtubeTrafficKindForUrl("https://www.youtube.com/shorts/abc")).toBe("shorts");
    expect(youtubeTrafficKindForUrl("https://www.youtube.com/oembed?url=x")).toBe("oembed");
    expect(youtubeTrafficKindForUrl("https://www.youtube.com/watch?v=abc")).toBe("page");
  });
});
