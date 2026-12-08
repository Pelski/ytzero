/**
 * What the system media controls should be told about playback right now.
 *
 * The Media Session registration is redone whenever what it can reach changes
 * (a new title, new neighbours in the list). The element does not pause or
 * replay while that happens, so no `play` event restates the state; it has to
 * be read from the element on every registration. Declaring the session over
 * (`"none"`) while audio still plays makes Android drop the lock-screen
 * controls.
 */
export function mediaPlaybackState(
  audio: { paused: boolean; ended: boolean } | null | undefined,
): MediaSessionPlaybackState {
  if (!audio || audio.ended) return "none";
  return audio.paused ? "paused" : "playing";
}
