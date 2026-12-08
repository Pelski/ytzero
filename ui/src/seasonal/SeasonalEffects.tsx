import { lazy, Suspense } from "react";
import { useSeasonalState } from "../seasonalTheme";

const SeasonalCanvas = lazy(() => import("./SeasonalCanvas"));
const SeasonalAccessory = lazy(() => import("./SeasonalAccessory"));

/** Particle layer over or behind the page. The effect code is only fetched while a theme is active. */
export function SeasonalBackdrop() {
  const { theme, particles } = useSeasonalState();
  if (!theme || (particles !== "screen" && particles !== "background")) return null;
  return <Suspense fallback={null}><SeasonalCanvas theme={theme} placement={particles} /></Suspense>;
}

/** Particles confined to the top bar; render as a child of the (positioned) top bar. */
export function SeasonalTopbarParticles() {
  const { theme, particles } = useSeasonalState();
  if (!theme || particles !== "topbar") return null;
  return <Suspense fallback={null}><SeasonalCanvas theme={theme} placement="topbar" /></Suspense>;
}

/** The theme to restyle the logo mark with, or null when the logo should stay as it is. */
export function useSeasonalLogoTheme() {
  const { theme, logo } = useSeasonalState();
  return logo ? theme : null;
}

/** Small decoration on the logo mark; render inside a positioned `.logo-mark`. */
export function SeasonalLogoAccessory({ theme }: { theme: NonNullable<ReturnType<typeof useSeasonalLogoTheme>> }) {
  return <Suspense fallback={null}><SeasonalAccessory theme={theme} /></Suspense>;
}
