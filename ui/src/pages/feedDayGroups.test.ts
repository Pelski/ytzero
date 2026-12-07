import { describe, expect, test } from "bun:test";
import { groupFeedByDay } from "./feedDayGroups";

type Item = { id: string; at: string | null };
const item = (id: string, at: string | null): Item => ({ id, at });
const summarize = (items: Item[], now: string, timeZone = "UTC") =>
  groupFeedByDay(items, (entry) => entry.at, new Date(now), timeZone)
    .map((group) => ({ label: group.label, ids: group.items.map((entry) => entry.id) }));

describe("groupFeedByDay", () => {
  // 2026-12-08 is a Tuesday.
  const now = "2026-12-08T10:00:00Z";

  test("labels the last seven days and collects everything older under earlier", () => {
    expect(summarize([
      item("today", "2026-12-08T08:00:00Z"),
      item("yesterday", "2026-12-07T22:00:00Z"),
      item("before", "2026-12-06T09:00:00Z"),
      item("thursday", "2026-12-03T09:00:00Z"),
      item("wednesday", "2026-12-02T09:00:00Z"),
      item("week-ago", "2026-12-01T09:00:00Z"),
      item("older", "2026-11-20T09:00:00Z"),
    ], now)).toEqual([
      { label: { kind: "today" }, ids: ["today"] },
      { label: { kind: "yesterday" }, ids: ["yesterday"] },
      { label: { kind: "beforeYesterday" }, ids: ["before"] },
      { label: { kind: "weekday", weekday: 4 }, ids: ["thursday"] },
      { label: { kind: "weekday", weekday: 3 }, ids: ["wednesday"] },
      { label: { kind: "earlier" }, ids: ["week-ago", "older"] },
    ]);
  });

  test("uses the profile time zone for the day boundary", () => {
    // 23:30 UTC on the 7th is already the 8th in Warsaw.
    expect(summarize([item("late", "2026-12-07T23:30:00Z")], now, "Europe/Warsaw"))
      .toEqual([{ label: { kind: "today" }, ids: ["late"] }]);
    expect(summarize([item("late", "2026-12-07T23:30:00Z")], now, "UTC"))
      .toEqual([{ label: { kind: "yesterday" }, ids: ["late"] }]);
  });

  test("keeps undated items in place without opening a duplicate label", () => {
    expect(summarize([
      item("a", "2026-12-08T08:00:00Z"),
      item("undated", null),
      item("b", "2026-12-08T07:00:00Z"),
    ], now)).toEqual([{ label: { kind: "today" }, ids: ["a", "undated", "b"] }]);
    expect(summarize([item("undated", null)], now)).toEqual([{ label: { kind: "earlier" }, ids: ["undated"] }]);
  });

  test("puts a future-dated video under today", () => {
    expect(summarize([item("premiere", "2026-12-10T08:00:00Z")], now))
      .toEqual([{ label: { kind: "today" }, ids: ["premiere"] }]);
  });
});
