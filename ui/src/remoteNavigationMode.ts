import { useSyncExternalStore } from "react";

/**
 * Device-local, opt-in switch for remote (D-pad) navigation. It describes the browser in
 * front of the user (a TV box versus a laptop), so it lives in `localStorage`, is never sent
 * to the server and is excluded from portable and exact backups. Off by default: until it is
 * switched on in Settings no remote-navigation key handler is installed at all.
 */
export const REMOTE_NAVIGATION_STORAGE_KEY = "ytzero.remoteNavigation";

const CHANGE_EVENT = "ytzero:remote-navigation-preference";

export function parseRemoteNavigationEnabled(value: string | null | undefined): boolean {
  return value === "1";
}

export function readRemoteNavigationEnabled(): boolean {
  try { return parseRemoteNavigationEnabled(globalThis.localStorage?.getItem(REMOTE_NAVIGATION_STORAGE_KEY)); } catch { return false; }
}

export function writeRemoteNavigationEnabled(enabled: boolean): void {
  try {
    if (enabled) globalThis.localStorage?.setItem(REMOTE_NAVIGATION_STORAGE_KEY, "1");
    else globalThis.localStorage?.removeItem(REMOTE_NAVIGATION_STORAGE_KEY);
  } catch {}
  globalThis.dispatchEvent?.(new Event(CHANGE_EVENT));
}

export function subscribeRemoteNavigationEnabled(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === REMOTE_NAVIGATION_STORAGE_KEY) listener(); };
  globalThis.addEventListener?.(CHANGE_EVENT, listener);
  globalThis.addEventListener?.("storage", onStorage);
  return () => {
    globalThis.removeEventListener?.(CHANGE_EVENT, listener);
    globalThis.removeEventListener?.("storage", onStorage);
  };
}

export function useRemoteNavigationEnabled(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(subscribeRemoteNavigationEnabled, readRemoteNavigationEnabled, () => false);
  return [enabled, writeRemoteNavigationEnabled];
}

/** True while the controller is installed; components gate remote-only behaviour on it. */
export function remoteNavigationOn(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.remoteNav === "on";
}
