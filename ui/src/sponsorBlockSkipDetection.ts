import type { SponsorSegment } from "./api";

export interface PlaybackSample {
  currentTime: number;
  playbackRate: number;
  at: number;
}

/**
 * YT Zero Enhance skips SponsorBlock segments inside the extension, so the
 * page only sees state samples (at most one per second) before and after the
 * jump. A skip looks like: the previous sample sat before or inside a segment
 * and the next sample, taken shortly after, landed at that segment's end.
 * Returns the skipped segment and how much of it was jumped over.
 */
export function detectSponsorBlockJump(
  previous: PlaybackSample | null,
  current: PlaybackSample,
  segments: readonly SponsorSegment[],
): { segment: SponsorSegment; skippedSeconds: number } | null {
  if (!previous) return null;
  const elapsed = current.at - previous.at;
  if (elapsed <= 0 || elapsed > 3_000) return null;
  const rate = Math.max(1, previous.playbackRate || 1, current.playbackRate || 1);
  const tolerance = 1.5 * rate;
  const naturalAdvance = (elapsed / 1_000) * rate;
  for (const segment of segments) {
    if (segment.actionType !== "skip") continue;
    const [start, end] = segment.segment;
    if (previous.currentTime < start - tolerance || previous.currentTime >= end - 0.3) continue;
    if (current.currentTime < end - 0.3 || current.currentTime > end + tolerance) continue;
    // Ordinary playback can carry a sample across a very short segment.
    if (current.currentTime - previous.currentTime <= naturalAdvance + 0.5) continue;
    return { segment, skippedSeconds: end - Math.max(start, previous.currentTime) };
  }
  return null;
}
