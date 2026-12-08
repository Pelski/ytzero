/**
 * Per-profile seasonal theme. `auto` picks the theme whose date window contains
 * today in the instance time zone (none outside every window), `off` never shows
 * one, and a theme name shows that theme on any day of the year.
 */
/** Themes tied to a date or an occasion; some have an automatic window, the rest are manual-only. */
export const EVENT_THEMES = [
  "christmas", "newyear", "valentines", "halloween", "easter", "stpatricks", "aprilfools", "earthday",
  "starwars", "pride", "childrensday", "party",
] as const;
/** Year-round moods, chosen manually. */
export const ATMOSPHERE_THEMES = ["winter", "spring", "summer", "autumn", "rain", "space", "ocean", "retro"] as const;
export const SEASONAL_THEMES = [...EVENT_THEMES, ...ATMOSPHERE_THEMES] as const;
export type SeasonalTheme = (typeof SEASONAL_THEMES)[number];
export const SEASONAL_THEME_SETTINGS = ["auto", "off", ...SEASONAL_THEMES] as const;
export type SeasonalThemeSetting = (typeof SEASONAL_THEME_SETTINGS)[number];

export function isSeasonalThemeSetting(value: unknown): value is SeasonalThemeSetting {
  return typeof value === "string" && (SEASONAL_THEME_SETTINGS as readonly string[]).includes(value);
}

/** Stored or restored values that fail validation fall back to the default. */
export function normalizeSeasonalThemeSetting(value: unknown): SeasonalThemeSetting {
  return isSeasonalThemeSetting(value) ? value : "auto";
}

/** Where the particles are drawn: over the page, behind the page content, inside the top bar, or nowhere. */
export const SEASONAL_PARTICLE_PLACEMENTS = ["screen", "background", "topbar", "off"] as const;
export type SeasonalParticlePlacement = (typeof SEASONAL_PARTICLE_PLACEMENTS)[number];

export function isSeasonalParticlePlacement(value: unknown): value is SeasonalParticlePlacement {
  return typeof value === "string" && (SEASONAL_PARTICLE_PLACEMENTS as readonly string[]).includes(value);
}

export function normalizeSeasonalParticlePlacement(value: unknown): SeasonalParticlePlacement {
  return isSeasonalParticlePlacement(value) ? value : "screen";
}

export function isSeasonalLogoSetting(value: unknown): value is "0" | "1" {
  return value === "0" || value === "1";
}

export function normalizeSeasonalLogoSetting(value: unknown): "0" | "1" {
  return value === "0" ? "0" : "1";
}

function isSeasonalTheme(value: unknown): value is SeasonalTheme {
  return typeof value === "string" && (SEASONAL_THEMES as readonly string[]).includes(value);
}

/** Themes the profile does not want, stored as a JSON array of ids. Returns null when the value is not an array of known ids. */
export function parseSeasonalThemeHidden(value: unknown): SeasonalTheme[] | null {
  let list: unknown = value;
  if (typeof value === "string") {
    try { list = JSON.parse(value); } catch { return null; }
  }
  if (!Array.isArray(list) || !list.every(isSeasonalTheme)) return null;
  return SEASONAL_THEMES.filter((theme) => list.includes(theme));
}

/** Lenient form for stored and restored values: unknown ids are dropped, duplicates collapsed, canonical order. */
export function normalizeSeasonalThemeHidden(value: unknown): SeasonalTheme[] {
  let list: unknown = value;
  if (typeof value === "string") {
    try { list = JSON.parse(value); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return SEASONAL_THEMES.filter((theme) => list.includes(theme));
}

export function serializeSeasonalThemeHidden(value: unknown): string {
  return JSON.stringify(normalizeSeasonalThemeHidden(value));
}

/**
 * Fixed automatic windows, inclusive [month, day] pairs on the calendar of the
 * instance time zone. They never overlap each other (see the test over a full year).
 */
export const SEASONAL_WINDOWS: readonly { theme: SeasonalTheme; from: [number, number]; to: [number, number] }[] = [
  { theme: "christmas", from: [12, 24], to: [12, 30] },
  { theme: "newyear", from: [12, 31], to: [1, 1] },
  { theme: "valentines", from: [2, 13], to: [2, 14] },
  { theme: "stpatricks", from: [3, 17], to: [3, 17] },
  { theme: "aprilfools", from: [4, 1], to: [4, 1] },
  { theme: "earthday", from: [4, 22], to: [4, 22] },
  { theme: "starwars", from: [5, 4], to: [5, 4] },
  { theme: "childrensday", from: [6, 1], to: [6, 1] },
  { theme: "halloween", from: [10, 25], to: [10, 31] },
];

/** Easter Sunday (Gregorian computus, Meeus/Jones/Butcher) as [month, day]. */
export function easterSunday(year: number): [number, number] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

/** Easter is Saturday to Monday around Easter Sunday. It moves, so any fixed window above wins when they coincide. */
const EASTER_DAYS_BEFORE = 1;
const EASTER_DAYS_AFTER = 1;

function calendarDate(now: Date, timeZone: string): [number, number, number] {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
    const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
    return [part("year"), part("month"), part("day")];
  } catch {
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  }
}

/** The theme whose window contains `now` in `timeZone`, or null. */
export function seasonalThemeFor(now: Date, timeZone: string): SeasonalTheme | null {
  const [year, month, day] = calendarDate(now, timeZone);
  const value = month * 100 + day;
  for (const { theme, from, to } of SEASONAL_WINDOWS) {
    const start = from[0] * 100 + from[1];
    const end = to[0] * 100 + to[1];
    if (start <= end ? value >= start && value <= end : value >= start || value <= end) return theme;
  }
  const [easterMonth, easterDay] = easterSunday(year);
  const offset = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, easterMonth - 1, easterDay)) / 86_400_000);
  return offset >= -EASTER_DAYS_BEFORE && offset <= EASTER_DAYS_AFTER ? "easter" : null;
}

/** The theme to show for a stored setting. Hidden themes never activate automatically; an explicit choice is always honoured. */
export function resolveSeasonalTheme(setting: unknown, now: Date, timeZone: string, hidden: readonly SeasonalTheme[] = []): SeasonalTheme | null {
  const normalized = normalizeSeasonalThemeSetting(setting);
  if (normalized === "off") return null;
  if (normalized !== "auto") return normalized;
  const theme = seasonalThemeFor(now, timeZone);
  return theme && !hidden.includes(theme) ? theme : null;
}
