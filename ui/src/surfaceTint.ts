import {
  normalizeSurfaceTint, normalizeSurfaceTintStrength, parseSurfaceTint, SURFACE_TINT_STRENGTH_DEFAULT, SURFACE_TINT_STRENGTH_MAX, SURFACE_TINT_STRENGTH_MIN,
} from "../../shared/surfaceTint";

export { SURFACE_TINT_STRENGTH_DEFAULT, SURFACE_TINT_STRENGTH_MAX, SURFACE_TINT_STRENGTH_MIN };

/** Rebuildable cache of the applied tint (`#rrggbb/strength`) so the first paint already has it; the settings are the source of truth. */
export const SURFACE_TINT_STORAGE_KEY = "surfaceTint";

const TEXT: Rgb = [241, 241, 241];
const TEXT_SECONDARY: Rgb = [170, 170, 170];
/** The lightest card the wash can land on: glass over the page plus its fill, or the brushed-metal highlight. */
const LIGHTEST_CARD: Rgb = [49, 49, 49];
/** WCAG AA for body text, with a little margin for the gradient's strong end and anti-aliasing. */
const MIN_CONTRAST = 4.6;
/** Secondary text (descriptions, meta) must stay readable too, at the 3:1 WCAG asks of large text and UI. */
const MIN_CONTRAST_SECONDARY = 3.1;

type Rgb = readonly [number, number, number];

function rgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex([r, g, b]: Rgb) {
  return `#${[r, g, b].map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
}

function luminance([r, g, b]: Rgb) {
  const [lr, lg, lb] = [r, g, b].map((channel) => { const c = channel / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

export function contrastRatio(a: Rgb, b: Rgb) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** The colour as painted at the wash's strongest point over the lightest card. */
function washed(color: Rgb, strength: number): Rgb {
  const alpha = strength / 100;
  return [0, 1, 2].map((i) => color[i] * alpha + LIGHTEST_CARD[i] * (1 - alpha)) as unknown as Rgb;
}

/**
 * Darkens a bright tint just enough that body text keeps at least 4.5:1 (and secondary text 3:1) on a
 * card washed with it at `strength` percent. Colours that already pass are returned unchanged.
 */
export function readableSurfaceTint(hex: string, strength: number): string {
  const color = rgb(hex);
  const passes = (scale: number) => {
    const card = washed(color.map((c) => c * scale) as unknown as Rgb, strength);
    return contrastRatio(TEXT, card) >= MIN_CONTRAST && contrastRatio(TEXT_SECONDARY, card) >= MIN_CONTRAST_SECONDARY;
  };
  if (passes(1)) return hex;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 12; step += 1) {
    const mid = (low + high) / 2;
    if (passes(mid)) low = mid; else high = mid;
  }
  return toHex(color.map((c) => c * low) as unknown as Rgb);
}

/** Switches the card wash on for a valid colour, or off for "". Applied to <html>, so it reaches every card and never the page. */
export function applySurfaceTint(tint: unknown, strength: unknown) {
  const color = normalizeSurfaceTint(tint);
  const percent = normalizeSurfaceTintStrength(strength);
  const root = document.documentElement;
  try {
    if (color) localStorage.setItem(SURFACE_TINT_STORAGE_KEY, `${color}/${percent}`); else localStorage.removeItem(SURFACE_TINT_STORAGE_KEY);
  } catch { /* storage unavailable */ }
  if (!color) {
    delete root.dataset.surfaceTint;
    root.style.removeProperty("--surface-tint");
    root.style.removeProperty("--surface-tint-strength");
    return;
  }
  root.dataset.surfaceTint = "on";
  root.style.setProperty("--surface-tint", readableSurfaceTint(color, percent));
  root.style.setProperty("--surface-tint-strength", `${percent}%`);
}

export function applyStoredSurfaceTint() {
  let stored: string | null = null;
  try { stored = localStorage.getItem(SURFACE_TINT_STORAGE_KEY); } catch { /* storage unavailable */ }
  const [color, strength] = (stored ?? "").split("/");
  applySurfaceTint(parseSurfaceTint(color) ?? "", strength);
}
