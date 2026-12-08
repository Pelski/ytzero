import { useEffect, useRef, type RefObject } from "react";
import { audioStallStep, bufferedSecondsAhead, initialAudioStallState } from "../audioStallWatch";

const STALL_SAMPLE_MS = 1_000;
/** Far below anything audible, but large enough that the browser cannot skip the seek. */
const STALL_NUDGE_SECONDS = 0.01;

/**
 * Recover audio that has quietly starved: the element keeps its source and
 * position, never raises an error, and simply stops producing sound (seen on
 * iOS after seeking far into a long track). It first asks the element to
 * request its data again, then hands over to `rebuild` for the source swap.
 * Only on-demand audio is watched; hls.js recovers live audio itself.
 */
export function useAudioStallRecovery({
  audioRef,
  enabled,
  rebuild,
}: {
  audioRef: RefObject<HTMLAudioElement | null>;
  enabled: boolean;
  /** Replace the source, keeping the listener's position. Called at most once at a time. */
  rebuild: () => Promise<void>;
}): void {
  const rebuildRef = useRef(rebuild);
  rebuildRef.current = rebuild;

  useEffect(() => {
    if (!enabled) return;
    let watch = initialAudioStallState;
    let rebuilding = false;
    const timer = window.setInterval(() => {
      const audio = audioRef.current;
      if (!audio || rebuilding) return;
      const step = audioStallStep(watch, {
        at: Date.now(),
        currentTime: audio.currentTime,
        paused: audio.paused,
        ended: audio.ended,
        seeking: audio.seeking,
        readyState: audio.readyState,
        bufferedAhead: bufferedSecondsAhead(audio.buffered, audio.currentTime),
      });
      watch = step.state;
      if (step.action === "nudge") {
        // Seeking onto the current position can be optimised away; a tiny step cannot.
        const limit = Number.isFinite(audio.duration) ? audio.duration : Infinity;
        try { audio.currentTime = Math.min(audio.currentTime + STALL_NUDGE_SECONDS, limit); } catch { return; }
        void audio.play().catch(() => {});
      } else if (step.action === "rebuild") {
        rebuilding = true;
        void rebuildRef.current().catch(() => {}).finally(() => { rebuilding = false; });
      }
    }, STALL_SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [audioRef, enabled]);
}
