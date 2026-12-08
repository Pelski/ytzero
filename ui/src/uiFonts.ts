import type { I18nKey } from "./i18n";
import { isUiFontSetting, parseUiFontSetting } from "../../shared/uiFont";

/** The stack the app has always used; it is also the fallback behind any chosen font. */
export const DEFAULT_UI_FONT_STACK = '"Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
export const UI_FONT_STORAGE_KEY = "uiFont";
export const UI_FONT_CSS_VARIABLE = "--app-font-family";

/** Generic CSS families offered by name. They are keywords, so they are never quoted. */
export const GENERIC_UI_FONTS: readonly { value: string; labelKey: I18nKey; stack: string }[] = [
  { value: "system-ui", labelKey: "uiFontSystem", stack: `system-ui, ${DEFAULT_UI_FONT_STACK}` },
  { value: "ui-rounded", labelKey: "uiFontRounded", stack: `ui-rounded, "SF Pro Rounded", "Varela Round", ${DEFAULT_UI_FONT_STACK}` },
  { value: "ui-serif", labelKey: "uiFontSerif", stack: 'ui-serif, Georgia, Cambria, "Times New Roman", serif' },
  { value: "ui-monospace", labelKey: "uiFontMonospace", stack: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace' },
];
const GENERIC_STACKS = new Map(GENERIC_UI_FONTS.map((font) => [font.value, font.stack]));

/** Common families across macOS, iOS, Windows, Linux and Android; only the installed ones are listed. */
const CURATED_UI_FONTS: readonly string[] = [
  // Apple
  "SF Pro Text", "SF Pro Display", "SF Pro Rounded", "SF Compact", "New York", "Helvetica Neue", "Helvetica", "Avenir", "Avenir Next",
  "Futura", "Gill Sans", "Optima", "Palatino", "Baskerville", "Hoefler Text", "Didot", "American Typewriter", "Menlo", "Monaco", "SF Mono",
  "Lucida Grande", "Geneva", "Charter", "Seravek", "Iowan Old Style",
  // Windows
  "Segoe UI", "Segoe UI Variable", "Calibri", "Cambria", "Candara", "Consolas", "Constantia", "Corbel", "Georgia", "Verdana", "Tahoma",
  "Trebuchet MS", "Arial", "Arial Narrow", "Times New Roman", "Courier New", "Book Antiqua", "Century Gothic", "Franklin Gothic Medium",
  "Garamond", "Lucida Sans Unicode", "Palatino Linotype", "Rockwell", "Sitka Text", "Bahnschrift", "Cascadia Code", "Comic Sans MS", "Impact",
  // Linux / Android / ChromeOS
  "Ubuntu", "Ubuntu Mono", "Cantarell", "DejaVu Sans", "DejaVu Serif", "DejaVu Sans Mono", "Liberation Sans", "Liberation Serif",
  "Noto Sans", "Noto Serif", "Noto Sans Mono", "Droid Sans", "Roboto Condensed", "Roboto Mono", "Roboto Slab", "Google Sans", "Product Sans",
  "Oxygen", "Fira Sans", "Fira Code", "Fira Mono",
  // Popular families people install themselves
  "Inter", "Roboto", "Open Sans", "Lato", "Montserrat", "Poppins", "Nunito", "Nunito Sans", "Raleway", "Work Sans", "Source Sans 3",
  "Source Sans Pro", "Source Serif 4", "Source Code Pro", "IBM Plex Sans", "IBM Plex Serif", "IBM Plex Mono", "JetBrains Mono", "Merriweather",
  "Playfair Display", "PT Sans", "Libre Baskerville", "Atkinson Hyperlegible", "Lexend", "Manrope", "DM Sans", "Space Grotesk", "Cabin", "Karla",
  "OpenDyslexic",
];

/** Writing systems whose users need a family that the Latin list above does not cover. */
const CJK_UI_FONTS: readonly string[] = [
  "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Noto Sans JP", "Noto Sans KR", "Noto Sans SC", "Noto Sans TC",
  "Malgun Gothic", "Apple SD Gothic Neo", "PingFang SC", "Microsoft YaHei",
];

export const UI_FONT_CANDIDATES: readonly string[] = [...CURATED_UI_FONTS, ...CJK_UI_FONTS];

const PROBE_TEXT = "mmmmmmmmmmlliWi@0O1";
const PROBE_FALLBACKS = ["monospace", "serif", "sans-serif"] as const;

/**
 * `document.fonts.check` answers true for a family that is not installed, so
 * installation is detected by drawing text and comparing the width against
 * several generic fallbacks: an installed family differs from at least one.
 */
export function detectInstalledFonts(candidates: readonly string[]): string[] {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return [];
  const widthOf = (family: string) => {
    context.font = `72px ${family}`;
    return context.measureText(PROBE_TEXT).width;
  };
  const baselines = PROBE_FALLBACKS.map((fallback) => widthOf(fallback));
  return candidates.filter((name) => PROBE_FALLBACKS.some((fallback, index) => widthOf(`"${name}", ${fallback}`) !== baselines[index]));
}

/** Unique valid family names, case-insensitively de-duplicated, in locale order; the first spelling wins. */
export function mergeFontFamilies(...groups: readonly (readonly string[])[]): string[] {
  const seen = new Map<string, string>();
  for (const group of groups) {
    for (const raw of group) {
      const name = parseUiFontSetting(raw);
      if (!name) continue;
      const key = name.toLocaleLowerCase();
      if (!seen.has(key)) seen.set(key, name);
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
}

/** Families the picker shows besides the default and the generic ones; the saved font is always present. */
export function buildFontFamilyList(detected: readonly string[], local: readonly string[], current: string): string[] {
  const generic = new Set(GENERIC_STACKS.keys());
  return mergeFontFamilies(detected, local, current ? [current] : []).filter((name) => !generic.has(name));
}

export function uiFontStack(name: string): string {
  const generic = GENERIC_STACKS.get(name);
  if (generic) return generic;
  return name ? `"${name}", ${DEFAULT_UI_FONT_STACK}` : DEFAULT_UI_FONT_STACK;
}

interface LocalFontData { family: string }
type QueryLocalFonts = () => Promise<LocalFontData[]>;

export function canQueryLocalFonts(): boolean {
  return typeof (window as { queryLocalFonts?: QueryLocalFonts }).queryLocalFonts === "function";
}

/** Asks the browser for permission and returns every installed family. Rejects if permission is denied. */
export async function queryLocalFontFamilies(): Promise<string[]> {
  const query = (window as { queryLocalFonts?: QueryLocalFonts }).queryLocalFonts;
  if (!query) return [];
  const fonts = await query.call(window);
  return mergeFontFamilies(fonts.map((font) => font.family));
}

export function applyUiFont(name: string) {
  const safe = parseUiFontSetting(name) ?? "";
  const root = document.documentElement;
  try { if (safe) localStorage.setItem(UI_FONT_STORAGE_KEY, safe); else localStorage.removeItem(UI_FONT_STORAGE_KEY); } catch { /* storage unavailable */ }
  if (safe) root.style.setProperty(UI_FONT_CSS_VARIABLE, uiFontStack(safe));
  else root.style.removeProperty(UI_FONT_CSS_VARIABLE);
}

export function applyStoredUiFont() {
  let stored: string | null = null;
  try { stored = localStorage.getItem(UI_FONT_STORAGE_KEY); } catch { /* storage unavailable */ }
  applyUiFont(stored && isUiFontSetting(stored) ? stored : "");
}
