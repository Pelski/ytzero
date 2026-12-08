import { useCallback, useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";

/**
 * A browser can refuse autoplay with sound, so the player starts muted instead.
 * That mute is the browser's decision, not the viewer's: it is not remembered
 * (otherwise every later video would start muted), and the first click or key
 * press, which is the interaction the browser waits for, gives the sound back.
 */
export function useForcedAutoplayMute(
  videoRef: RefObject<HTMLVideoElement | null>,
  setMuted: Dispatch<SetStateAction<boolean>>,
) {
  const forcedRef = useRef(false);
  const stopListeningRef = useRef<() => void>(() => {});
  useEffect(() => () => stopListeningRef.current(), []);

  const forceMute = useCallback((video: HTMLVideoElement) => {
    video.muted = true;
    forcedRef.current = true;
    setMuted(true);
    stopListeningRef.current();
    const restoreSound = (event: Event) => {
      // Only a real activation lets the browser accept the unmute; Escape and scripted events are not one.
      if (!event.isTrusted || (event instanceof KeyboardEvent && event.key === "Escape")) return;
      stopListeningRef.current();
      if (!forcedRef.current) return;
      forcedRef.current = false;
      const current = videoRef.current;
      if (current) current.muted = false;
      setMuted(false);
    };
    window.addEventListener("click", restoreSound);
    window.addEventListener("keydown", restoreSound);
    stopListeningRef.current = () => {
      window.removeEventListener("click", restoreSound);
      window.removeEventListener("keydown", restoreSound);
      stopListeningRef.current = () => {};
    };
  }, [setMuted, videoRef]);

  /** Whether the current mute state is the viewer's choice and may be remembered. */
  const isViewerChoice = useCallback((muted: boolean): boolean => {
    if (!muted) forcedRef.current = false;
    return !forcedRef.current;
  }, []);

  return { forceMute, isViewerChoice };
}
