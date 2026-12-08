import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { DEFAULT_SHORTCUTS, type ShortcutBindings } from "../keyboardShortcuts";
import { useRemoteNavigationEnabled } from "../remoteNavigationMode";

let shortcutBindings: ShortcutBindings = DEFAULT_SHORTCUTS;

/** The signed-in shell reports the user's player shortcuts so WASD never takes a key one of them owns. */
export function useRemoteNavigationBindings(bindings: ShortcutBindings) {
  useEffect(() => {
    shortcutBindings = bindings;
    return () => { shortcutBindings = DEFAULT_SHORTCUTS; };
  }, [bindings]);
}

/**
 * Remote (D-pad) navigation for every screen, including login and public pages. Renders nothing.
 * The controller and its spatial-navigation engine are a separate chunk fetched only once the
 * device preference is switched on, so the default (off) never downloads them.
 */
export default function RemoteNavigation() {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const [enabled] = useRemoteNavigationEnabled();
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let stop: (() => void) | null = null;
    void import("../remoteNavigationController").then(({ startRemoteNavigation }) => {
      if (cancelled) return;
      stop = startRemoteNavigation({
        navigate: (to) => { if (typeof to === "number") navigateRef.current(to); else navigateRef.current(to); },
        bindings: () => shortcutBindings,
      });
    });
    return () => { cancelled = true; stop?.(); };
  }, [enabled]);
  return null;
}
