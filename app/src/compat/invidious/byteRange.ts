/**
 * The most one range answer carries.
 *
 * A player opens with `bytes=0-`, meaning "the rest", then drinks at playback
 * speed. Answering that literally holds a socket open for minutes between
 * reads, and anything on the path (this server's idle timeout, a proxy) closes
 * a connection that quiet. Every answer is bounded and the player comes back
 * for the next range, as it already does.
 */
export const MAX_ANSWER_BYTES = 8 * 1024 * 1024;

export type ByteRange = { start: number; end: number } | "unsatisfiable";

/** A single `bytes=` range clamped to the file and to `MAX_ANSWER_BYTES`; null when the header is absent or not a single range. */
export function parseByteRange(header: string | null | undefined, size: number): ByteRange | null {
  const match = header?.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!match || (!match[1] && !match[2])) return null;
  if (size <= 0) return "unsatisfiable";
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return "unsatisfiable";
  }
  return { start, end: Math.min(end, size - 1, start + MAX_ANSWER_BYTES - 1) };
}
