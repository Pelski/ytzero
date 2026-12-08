export interface TrendDay {
  day: string;
  seconds: number;
}

export interface TrendBar {
  /** First and last calendar day the bar covers (equal for a single day). */
  from: string;
  to: string;
  /** Total playback in the bar. */
  seconds: number;
  /** Playback per day in the bar: the bar's height, comparable to the daily average. */
  perDay: number;
  days: number;
}

/** Longer periods than this are grouped into weeks so each bar stays readable. */
export const DAILY_TREND_MAX_DAYS = 90;
const WEEK = 7;

/**
 * Bars for the "viewing over time" chart: one per day up to `DAILY_TREND_MAX_DAYS`,
 * otherwise one per 7 days counted back from the most recent day, so the newest
 * bar is a full week and only the oldest may be shorter.
 */
export function trendBars(daily: readonly TrendDay[]): TrendBar[] {
  if (daily.length <= DAILY_TREND_MAX_DAYS) {
    return daily.map((item) => ({ from: item.day, to: item.day, seconds: item.seconds, perDay: item.seconds, days: 1 }));
  }
  const bars: TrendBar[] = [];
  for (let end = daily.length; end > 0; end -= WEEK) {
    const week = daily.slice(Math.max(0, end - WEEK), end);
    const seconds = week.reduce((total, item) => total + item.seconds, 0);
    bars.push({ from: week[0].day, to: week[week.length - 1].day, seconds, perDay: seconds / week.length, days: week.length });
  }
  return bars.reverse();
}
