import { describe, expect, test } from "bun:test";
import { mediaPlaybackState } from "./mediaSessionState";

describe("mediaPlaybackState", () => {
  test("a running element is playing, so re-registering the session does not lose it", () => {
    expect(mediaPlaybackState({ paused: false, ended: false })).toBe("playing");
  });

  test("a paused element is paused, not gone", () => {
    expect(mediaPlaybackState({ paused: true, ended: false })).toBe("paused");
  });

  test("a finished element is gone", () => {
    expect(mediaPlaybackState({ paused: true, ended: true })).toBe("none");
    expect(mediaPlaybackState({ paused: false, ended: true })).toBe("none");
  });

  test("no element is gone", () => {
    expect(mediaPlaybackState(null)).toBe("none");
    expect(mediaPlaybackState(undefined)).toBe("none");
  });
});
