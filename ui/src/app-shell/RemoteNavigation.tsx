import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { DEFAULT_SHORTCUTS, type ShortcutBindings } from "../keyboardShortcuts";
import { startRemoteNavigation } from "../remoteNavigationController";

let shortcutBindings: ShortcutBindings = DEFAULT_SHORTCUTS;

/** The signed-in shell reports the user's player shortcuts so WASD never takes a key one of them owns. */
export function useRemoteNavigationBindings(bindings: ShortcutBindings) {
  useEffect(() => {
    shortcutBindings = bindings;
    return () => { shortcutBindings = DEFAULT_SHORTCUTS; };
  }, [bindings]);
}

/** Remote (D-pad) navigation for every screen, including login and public pages. Renders nothing. */
export default function RemoteNavigation() {
  const navigate = useNavigate();
  useEffect(() => startRemoteNavigation({
    navigate: (to) => { if (typeof to === "number") navigate(to); else navigate(to); },
    bindings: () => shortcutBindings,
  }), [navigate]);
  return null;
}
