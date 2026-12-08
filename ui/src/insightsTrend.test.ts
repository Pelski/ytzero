import { describe, expect, test } from "bun:test";
import { DAILY_TREND_MAX_DAYS, trendBars, type TrendDay } from "./insightsTrend";

const days = (count: number, seconds = (index: number) => index): TrendDay[] =>
  Array.from({ length: count }, (_, index) => ({ day: `d${index}`, seconds: seconds(index) }));

describe("viewing-over-time bars", () => {
  test("keeps one bar per day for short periods", () => {
    const bars = trendBars(days(DAILY_TREND_MAX_DAYS));
    expect(bars.length).toBe(DAILY_TREND_MAX_DAYS);
    expect(bars[5]).toEqual({ from: "d5", to: "d5", seconds: 5, perDay: 5, days: 1 });
  });

  test("groups a year into weeks ending on the latest day, only the oldest week partial", () => {
    const bars = trendBars(days(365, () => 70));
    expect(bars.length).toBe(53);
    expect(bars[bars.length - 1]).toEqual({ from: "d358", to: "d364", seconds: 490, perDay: 70, days: 7 });
    expect(bars[0]).toEqual({ from: "d0", to: "d0", seconds: 70, perDay: 70, days: 1 });
  });

  test("bar height is playback per day, so it compares with the daily average", () => {
    const bars = trendBars(days(98, (index) => (index >= 91 ? 700 : 0)));
    expect(bars[bars.length - 1].perDay).toBe(100);
    expect(bars[bars.length - 1].seconds).toBe(700);
    expect(bars.reduce((total, bar) => total + bar.seconds, 0)).toBe(4_900);
  });
});
