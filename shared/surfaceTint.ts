/**
 * Per-profile card tint: a light colour wash over cards and panels (never the
 * page). `surface_tint` is empty (off) or a lowercase `#rrggbb`; the strength is
 * the opacity of the wash in percent. Both reach CSS custom properties, so only
 * these exact shapes are valid.
 */
export const SURFACE_TINT_STRENGTH_MIN = 2;
export const SURFACE_TINT_STRENGTH_MAX = 40;
export const SURFACE_TINT_STRENGTH_DEFAULT = 12;

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
const STRENGTH_PATTERN = /^(?:[2-9]|[1-3]\d|40)$/;

/** Returns the canonical lowercase colour (or "" for off), or null when the value is not a tint colour. */
export function parseSurfaceTint(value: unknown): string | null {
  if (value === "") return "";
  return typeof value === "string" && HEX_PATTERN.test(value) ? value.toLowerCase() : null;
}

/** Accepts an integer in range, given as a number or its canonical decimal string; returns it as a string, or null. */
export function parseSurfaceTintStrength(value: unknown): string | null {
  const text = typeof value === "number" && Number.isInteger(value) ? String(value) : value;
  return typeof text === "string" && STRENGTH_PATTERN.test(text) ? text : null;
}

/** Stored or restored values that fail validation fall back to off. */
export function normalizeSurfaceTint(value: unknown): string {
  return parseSurfaceTint(value) ?? "";
}

/** Unreadable values restore as the default; integers outside the range are clamped into it. */
export function normalizeSurfaceTintStrength(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isInteger(number)) return SURFACE_TINT_STRENGTH_DEFAULT;
  return Math.min(SURFACE_TINT_STRENGTH_MAX, Math.max(SURFACE_TINT_STRENGTH_MIN, number));
}
