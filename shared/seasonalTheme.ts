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
export const SEASONAL_PARTICLE_PLACEMENTS = ["background", "screen", "topbar", "off"] as const;
export type SeasonalParticlePlacement = (typeof SEASONAL_PARTICLE_PLACEMENTS)[number];

export function isSeasonalParticlePlacement(value: unknown): value is SeasonalParticlePlacement {
  return typeof value === "string" && (SEASONAL_PARTICLE_PLACEMENTS as readonly string[]).includes(value);
}

export function normalizeSeasonalParticlePlacement(value: unknown): SeasonalParticlePlacement {
  return isSeasonalParticlePlacement(value) ? value : "background";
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

/** An inclusive window between two "MM-DD" days on the instance calendar; it may wrap the year end (12-01 to 02-28). */
export interface SeasonalDateWindow { from: string; to: string }
/** Easter only: days around Easter Sunday (0–14 each), computed per year. */
export interface SeasonalEasterWindow { before: number; after: number }
export type SeasonalWindowRule = SeasonalDateWindow | SeasonalEasterWindow;
/**
 * Per-profile overrides of the automatic windows. A theme that is absent uses its
 * built-in window; `null` means never automatic; any theme can be given a window.
 */
export type SeasonalThemeSchedule = Partial<Record<SeasonalTheme, SeasonalWindowRule | null>>;

export const SEASONAL_EASTER_MAX_DAYS = 14;

/** Built-in automatic windows. Atmospheres have none: they are manual unless the profile schedules them. */
export const DEFAULT_SEASONAL_SCHEDULE: Readonly<Partial<Record<SeasonalTheme, SeasonalWindowRule>>> = {
  christmas: { from: "12-24", to: "12-30" },
  newyear: { from: "12-31", to: "01-01" },
  valentines: { from: "02-13", to: "02-14" },
  stpatricks: { from: "03-17", to: "03-17" },
  aprilfools: { from: "04-01", to: "04-01" },
  earthday: { from: "04-22", to: "04-22" },
  starwars: { from: "05-04", to: "05-04" },
  childrensday: { from: "06-01", to: "06-01" },
  halloween: { from: "10-25", to: "10-31" },
  easter: { before: 1, after: 1 },
};

/** The "seasons as a backdrop" preset: meteorological seasons for the four atmospheres. */
export const SEASONS_BACKDROP_SCHEDULE: Readonly<Record<"winter" | "spring" | "summer" | "autumn", SeasonalDateWindow>> = {
  winter: { from: "12-01", to: "02-29" },
  spring: { from: "03-01", to: "05-31" },
  summer: { from: "06-01", to: "08-31" },
  autumn: { from: "09-01", to: "11-30" },
};

/**
 * Automatic resolution is layered. The first event (in this order) whose window
 * contains today wins; only if none does, the first atmosphere (in
 * ATMOSPHERE_THEMES order) does. Easter is last among events so that it yields to
 * every other event when their windows coincide.
 */
export const SEASONAL_EVENT_PRIORITY: readonly SeasonalTheme[] = [
  "christmas", "newyear", "valentines", "stpatricks", "aprilfools", "earthday", "starwars", "childrensday", "halloween", "pride", "party", "easter",
];

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // February counts 29: leap day is a valid choice

/** "MM-DD" as month*100+day, or null when it is not a real calendar day (02-29 is real). */
function parseMonthDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1] ? month * 100 + day : null;
}

function isEasterDays(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= SEASONAL_EASTER_MAX_DAYS;
}

/** A well-formed rule for the theme (Easter takes before/after, every other theme from/to), or undefined. */
function readRule(theme: SeasonalTheme, value: unknown): SeasonalWindowRule | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const rule = value as Record<string, unknown>;
  const keys = Object.keys(rule);
  if (theme === "easter") {
    return keys.length === 2 && isEasterDays(rule.before) && isEasterDays(rule.after) ? { before: rule.before, after: rule.after } : undefined;
  }
  return keys.length === 2 && parseMonthDay(rule.from) !== null && parseMonthDay(rule.to) !== null
    ? { from: rule.from as string, to: rule.to as string }
    : undefined;
}

function readSchedule(value: unknown, strict: boolean): SeasonalThemeSchedule | null {
  let object: unknown = value;
  if (typeof value === "string") {
    try { object = JSON.parse(value); } catch { return strict ? null : {}; }
  }
  if (!object || typeof object !== "object" || Array.isArray(object)) return strict ? null : {};
  const input = object as Record<string, unknown>;
  if (strict && Object.keys(input).some((key) => !isSeasonalTheme(key))) return null;
  const schedule: SeasonalThemeSchedule = {};
  for (const theme of SEASONAL_THEMES) {
    if (!(theme in input)) continue;
    const entry = input[theme];
    const rule = entry === null ? null : readRule(theme, entry);
    if (rule === undefined) {
      if (strict) return null;
      continue;
    }
    schedule[theme] = rule;
  }
  return schedule;
}

/** Strict form for requests: null unless every key is a known theme and every entry a valid rule or null. */
export function parseSeasonalThemeSchedule(value: unknown): SeasonalThemeSchedule | null {
  return readSchedule(value, true);
}

/** Lenient form for stored and restored values: invalid entries are dropped, the rest kept in canonical order. */
export function normalizeSeasonalThemeSchedule(value: unknown): SeasonalThemeSchedule {
  return readSchedule(value, false) ?? {};
}

export function serializeSeasonalThemeSchedule(value: unknown): string {
  return JSON.stringify(normalizeSeasonalThemeSchedule(value));
}

/** The window in force for a theme: the profile's override (null = never) or the built-in one. */
export function seasonalWindowFor(theme: SeasonalTheme, schedule: SeasonalThemeSchedule = {}): SeasonalWindowRule | null {
  return theme in schedule ? schedule[theme] ?? null : DEFAULT_SEASONAL_SCHEDULE[theme] ?? null;
}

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

function calendarDate(now: Date, timeZone: string): [number, number, number] {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
    const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
    return [part("year"), part("month"), part("day")];
  } catch {
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  }
}

function isLeapYear(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Whether the calendar day (year, month, day) is inside the rule. In a non-leap year 02-29 counts as 02-28. */
function ruleContains(rule: SeasonalWindowRule, year: number, month: number, day: number): boolean {
  if ("before" in rule) {
    const [easterMonth, easterDay] = easterSunday(year);
    const offset = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, easterMonth - 1, easterDay)) / 86_400_000);
    return offset >= -rule.before && offset <= rule.after;
  }
  const clamp = (value: number) => (value === 229 && !isLeapYear(year) ? 228 : value);
  const start = clamp(parseMonthDay(rule.from) ?? 0);
  const end = clamp(parseMonthDay(rule.to) ?? 0);
  const today = month * 100 + day;
  return start <= end ? today >= start && today <= end : today >= start || today <= end;
}

export interface SeasonalResolveOptions {
  schedule?: SeasonalThemeSchedule;
  /** Themes that never activate automatically. */
  hidden?: readonly SeasonalTheme[];
}

/**
 * The theme automatic mode shows on `now` in `timeZone`, or null. Events override
 * atmospheres; within a layer see SEASONAL_EVENT_PRIORITY and ATMOSPHERE_THEMES.
 */
export function seasonalThemeFor(now: Date, timeZone: string, { schedule = {}, hidden = [] }: SeasonalResolveOptions = {}): SeasonalTheme | null {
  const [year, month, day] = calendarDate(now, timeZone);
  for (const layer of [SEASONAL_EVENT_PRIORITY, ATMOSPHERE_THEMES] as readonly (readonly SeasonalTheme[])[]) {
    for (const theme of layer) {
      if (hidden.includes(theme)) continue;
      const rule = seasonalWindowFor(theme, schedule);
      if (rule && ruleContains(rule, year, month, day)) return theme;
    }
  }
  return null;
}

/** The theme to show for a stored setting. Hidden themes never activate automatically; an explicit choice is always honoured. */
export function resolveSeasonalTheme(setting: unknown, now: Date, timeZone: string, options: SeasonalResolveOptions = {}): SeasonalTheme | null {
  const normalized = normalizeSeasonalThemeSetting(setting);
  if (normalized === "off") return null;
  return normalized === "auto" ? seasonalThemeFor(now, timeZone, options) : normalized;
}
