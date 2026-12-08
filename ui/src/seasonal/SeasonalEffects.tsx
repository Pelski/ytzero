import { lazy, Suspense } from "react";
import { useSeasonalTheme } from "../seasonalTheme";

const SeasonalCanvas = lazy(() => import("./SeasonalCanvas"));
const SeasonalAccessory = lazy(() => import("./SeasonalAccessory"));

/** Full-viewport particle layer. The effect code is only fetched while a theme is active. */
export function SeasonalBackdrop() {
  const theme = useSeasonalTheme();
  if (!theme) return null;
  return <Suspense fallback={null}><SeasonalCanvas theme={theme} /></Suspense>;
}

/** Small decoration on the logo mark; render inside a positioned `.logo-mark`. */
export function SeasonalLogoAccessory() {
  const theme = useSeasonalTheme();
  if (!theme) return null;
  return <Suspense fallback={null}><SeasonalAccessory theme={theme} /></Suspense>;
}
