import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  normalizeSeasonalLogoSetting, normalizeSeasonalParticlePlacement, normalizeSeasonalThemeHidden, normalizeSeasonalThemeSetting, resolveSeasonalTheme,
  type SeasonalParticlePlacement, type SeasonalTheme, type SeasonalThemeSetting,
} from "../../shared/seasonalTheme";
import { useI18n } from "./i18n";

/** The profile's saved seasonal preferences, mirrored from settings so any component can react to them. */
export interface SeasonalPreferences {
  theme: SeasonalThemeSetting;
  particles: SeasonalParticlePlacement;
  logo: boolean;
  hidden: readonly SeasonalTheme[];
}
let preferences: SeasonalPreferences = { theme: "auto", particles: "screen", logo: true, hidden: [] };
const listeners = new Set<() => void>();

/** Settings values as stored by the server (strings); missing or invalid ones fall back to the defaults. */
export function setSeasonalPreferences(settings: { seasonal_theme?: unknown; seasonal_particles?: unknown; seasonal_logo?: unknown; seasonal_theme_hidden?: unknown }): void {
  const next: SeasonalPreferences = {
    theme: normalizeSeasonalThemeSetting(settings.seasonal_theme),
    particles: normalizeSeasonalParticlePlacement(settings.seasonal_particles),
    logo: normalizeSeasonalLogoSetting(settings.seasonal_logo) === "1",
    hidden: normalizeSeasonalThemeHidden(settings.seasonal_theme_hidden),
  };
  const same = next.theme === preferences.theme && next.particles === preferences.particles && next.logo === preferences.logo
    && next.hidden.length === preferences.hidden.length && next.hidden.every((theme, index) => theme === preferences.hidden[index]);
  if (same) return;
  preferences = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export interface SeasonalState {
  /** The theme to decorate the app with right now, or null. */
  theme: SeasonalTheme | null;
  particles: SeasonalParticlePlacement;
  logo: boolean;
}

/** Re-evaluated every minute and whenever the page is shown again, so an open tab switches on and off by itself. */
export function useSeasonalState(): SeasonalState {
  const { timeZone } = useI18n();
  const current = useSyncExternalStore(subscribe, () => preferences);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (current.theme !== "auto") return;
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
  }, [current.theme, timeZone]);
  const theme = resolveSeasonalTheme(current.theme, now, timeZone, current.hidden);
  return useMemo(() => ({ theme, particles: current.particles, logo: current.logo }), [theme, current.particles, current.logo]);
}
