import { useEffect, useState, useSyncExternalStore } from "react";
import { normalizeSeasonalThemeSetting, resolveSeasonalTheme, type SeasonalTheme, type SeasonalThemeSetting } from "../../shared/seasonalTheme";
import { useI18n } from "./i18n";

// The profile's saved choice, mirrored from settings so any component can react to it.
let setting: SeasonalThemeSetting = "auto";
const listeners = new Set<() => void>();

export function setSeasonalThemeSetting(value: unknown): void {
  const next = normalizeSeasonalThemeSetting(value);
  if (next === setting) return;
  setting = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The theme to decorate the app with right now, or null. Re-evaluated every minute and whenever the page is shown again. */
export function useSeasonalTheme(): SeasonalTheme | null {
  const { timeZone } = useI18n();
  const current = useSyncExternalStore(subscribe, () => setting);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (current !== "auto") return;
    const refresh = () => setNow(new Date());
    refresh();
    const interval = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [current, timeZone]);
  return resolveSeasonalTheme(current, now, timeZone);
}
