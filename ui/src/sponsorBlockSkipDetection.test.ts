import { describe, expect, test } from "bun:test";
import type { SponsorSegment } from "./api";
import { detectSponsorBlockJump } from "./sponsorBlockSkipDetection";

const segment = (start: number, end: number, actionType = "skip"): SponsorSegment => ({
  category: "sponsor", actionType, segment: [start, end], UUID: `${start}-${end}`,
});
const sample = (currentTime: number, at: number, playbackRate = 1) => ({ currentTime, at, playbackRate });

describe("SponsorBlock jump detection", () => {
  test("recognizes the extension jumping from a segment start to its end", () => {
    const result = detectSponsorBlockJump(sample(99.6, 0), sample(140.2, 1_000), [segment(100, 140)]);
    expect(result?.segment.UUID).toBe("100-140");
    expect(result?.skippedSeconds).toBe(40);
  });

  test("ignores ordinary playback across a very short segment", () => {
    expect(detectSponsorBlockJump(sample(99.6, 0), sample(100.6, 1_000), [segment(100, 100.5)])).toBe(null);
  });

  test("ignores a manual seek that lands far from the segment end", () => {
    expect(detectSponsorBlockJump(sample(99.6, 0), sample(300, 1_000), [segment(100, 140)])).toBe(null);
  });

  test("ignores samples separated by a long pause in reporting", () => {
    expect(detectSponsorBlockJump(sample(99.6, 0), sample(140.2, 10_000), [segment(100, 140)])).toBe(null);
  });

  test("allows for faster playback between samples", () => {
    const result = detectSponsorBlockJump(sample(97.5, 0, 2), sample(142.5, 1_000, 2), [segment(100, 140)]);
    expect(result?.skippedSeconds).toBe(40);
  });

  test("ignores segments the player does not skip", () => {
    expect(detectSponsorBlockJump(sample(99.6, 0), sample(140.2, 1_000), [segment(100, 140, "mute")])).toBe(null);
  });
});
