import { describe, expect, test } from "bun:test";
import { isPrefetchQueue, playlistDownloadContext } from "../src/pages/usePlaylistDownloadPrefetch";

describe("playlist download prefetch", () => {
  test("covers personal playlist, YouTube playlist and Watch later queues", () => {
    expect(isPrefetchQueue({ version: 1, kind: "user-playlist", playlistUuid: "playlist" })).toBe(true);
    expect(isPrefetchQueue({ version: 1, kind: "channel-playlist", playlistId: "PL123", sort: "oldest" })).toBe(true);
    expect(isPrefetchQueue({ version: 1, kind: "watchlist", sort: "newest" })).toBe(true);
  });

  test("does not prefetch downloads for other queues", () => {
    expect(isPrefetchQueue({ version: 1, kind: "history" })).toBe(false);
    expect(isPrefetchQueue(null)).toBe(false);
  });
});

describe("playlist download context", () => {
  test("identifies the playlist whose quality should be used", () => {
    expect(playlistDownloadContext("PL1234567890", null)).toEqual({ kind: "channel-playlist", playlistId: "PL1234567890" });
    expect(playlistDownloadContext(undefined, { version: 1, kind: "user-playlist", playlistUuid: "playlist", sort: "added-newest" })).toEqual({ kind: "user-playlist", playlistUuid: "playlist" });
    expect(playlistDownloadContext(undefined, { version: 1, kind: "feed", tags: [], showAll: false, sort: "published" })).toBeUndefined();
  });
});
