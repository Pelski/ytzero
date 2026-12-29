import { expect, test } from "bun:test";
import { groupFeedByDay } from "../../../ui/src/pages/feedDayGroups";
import { feedDaySections } from "./feedDays";

const names = { today: "feedDayToday", yesterday: "feedDayYesterday", beforeYesterday: "feedDayBeforeYesterday", earlier: "feedDayEarlier" } as const;

test("splits the feed into the same days as the web feed", () => {
  const now = new Date("2026-12-28T22:30:00Z");
  const dates: Array<string | null> = ["2026-12-29T09:00:00Z", "2026-12-28 23:10:00", "2026-12-28T12:00:00Z", null, "2026-12-27", "2026-12-27T23:30:00Z",
    "2026-12-26T10:00:00+02:00", "2026-12-25T01:00:00Z", "2026-12-24T01:00:00Z", "2026-12-22T01:00:00Z", "2026-12-21T01:00:00Z", "2025-01-01T00:00:00Z"];
  for (const timeZone of ["UTC", "Europe/Warsaw", "America/Los_Angeles", "Asia/Tokyo"]) {
    const web = groupFeedByDay(dates, (date) => date, now, timeZone)
      .map((group) => ({ label: group.label.kind === "weekday" ? `feedDayWeekday${group.label.weekday}` : names[group.label.kind], count: group.items.length }));
    expect(feedDaySections(dates, (date) => date, now, timeZone) as Array<{ label: string; count: number }>).toEqual(web);
  }
  expect(feedDaySections([null], (date) => date, now, "UTC")).toEqual([{ label: "feedDayEarlier", count: 1 }]);
  expect(feedDaySections(dates.slice(0, 1), (date) => date, now, "Not/AZone")).toEqual([{ label: "feedDayToday", count: 1 }]);
});
