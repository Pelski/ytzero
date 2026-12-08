/**
 * Per-profile interface font. The value is a single font family name that the
 * browser interpolates into a CSS `font-family` declaration, so only characters
 * that cannot terminate a string, declaration or rule are accepted.
 * An empty string selects the application's default font stack.
 */
export const UI_FONT_MAX_LENGTH = 100;

const UI_FONT_PATTERN = /^[\p{L}\p{M}\p{N} _.'&+-]+$/u;

export function isUiFontSetting(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value === "") return true;
  return value === value.trim() && value.length <= UI_FONT_MAX_LENGTH && UI_FONT_PATTERN.test(value);
}

/** Trims; returns null when the name could not be embedded safely in CSS. */
export function parseUiFontSetting(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return isUiFontSetting(trimmed) ? trimmed : null;
}

/** Stored or restored values that fail validation fall back to the default font. */
export function normalizeUiFont(value: unknown): string {
  return parseUiFontSetting(value) ?? "";
}
