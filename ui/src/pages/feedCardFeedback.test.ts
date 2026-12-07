import { expect, test } from "bun:test";
import type { Video } from "../api";
import type { CardFeedback } from "../videoCardKeep";
import { feedVideosAfterFeedback, shelfVideosAfterFeedback } from "./feedCardFeedback";

const rows = [{ video_id: "partial", watched: null }, { video_id: "scheduled", watched: null }, { video_id: "other", watched: null }] as Video[];
test("stale shelf responses cannot reinsert completed or rejected cards", () => {
  const changes = new Map<string, CardFeedback>([["partial", "watched"], ["scheduled", "rejected"]]);
  expect(shelfVideosAfterFeedback(rows, changes).map((v) => v.video_id)).toEqual(["other"]);
  expect(shelfVideosAfterFeedback([{ video_id: "done", watched: 1 }] as Video[], new Map())).toEqual([]);
});
test("a completed card stays only in the chronological feed when requested", () => {
  const changes = new Map<string, CardFeedback>([["partial", "watched"]]);
  expect(feedVideosAfterFeedback(rows, changes, false).map((v) => v.video_id)).toEqual(["scheduled", "other"]);
  expect(feedVideosAfterFeedback(rows, changes, true)[0]?.watched).toBe(1);
  changes.set("partial", "unwatched");
  expect(feedVideosAfterFeedback(rows, changes, false)[0]?.watch_position).toBe(null);
});
