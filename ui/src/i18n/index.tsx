import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type React from "react";
import { api, type AppSettings, type Bucket } from "../api";
import { en } from "./locales/en";
import type { I18nKey, Language, Locale } from "./types";
import { DEFAULT_TIME_ZONE, normalizeTimeZone, parseAppTimestamp } from "../dateTime";
import { subscribe } from "../events";
import { localeFormats } from "./localeFormats";
import { LANGUAGE_CODES, LOCALE_TAGS, normalizeLanguage as normalizeLanguageCode, UI_LANGUAGES } from "../../../shared/uiLanguages";
import { isPublicSharePath } from "../publicSharePath";

export type { Language, I18nKey, Bucket } from "./types";

const LANGUAGE_KEY = "language";

const supportedLanguages: readonly Language[] = LANGUAGE_CODES;
const loadedLocales: Partial<Record<Language, Locale>> = { en };
const pendingLocales: Partial<Record<Language, Promise<Locale>>> = {};
export const localeLoaders: Record<Exclude<Language, "en">, () => Promise<Locale>> = {
  pl: () => import("./locales/pl").then((module) => module.pl),
  de: () => import("./locales/de").then((module) => module.de),
  fr: () => import("./locales/fr").then((module) => module.fr),
  es: () => import("./locales/es").then((module) => module.es),
  "pt-BR": () => import("./locales/pt-BR").then((module) => module.ptBR),
  ru: () => import("./locales/ru").then((module) => module.ru),
  ja: () => import("./locales/ja").then((module) => module.ja),
  hu: () => import("./locales/hu").then((module) => module.hu),
};

function localeFor(language: Language): Locale {
  return loadedLocales[language] ?? en;
}

async function loadLocale(language: Language): Promise<Locale> {
  const loaded = loadedLocales[language];
  if (loaded) return loaded;
  const pending = pendingLocales[language];
  if (pending) return pending;

  const request = localeLoaders[language as Exclude<Language, "en">]()
    .then((locale) => {
      loadedLocales[language] = locale;
      return locale;
    })
    .finally(() => {
      delete pendingLocales[language];
    });
  pendingLocales[language] = request;
  return request;
}

/** BCP 47 tags used for Intl date/number formatting. Single source of truth. */
export { LOCALE_TAGS } from "../../../shared/uiLanguages";

export type SettingsWithLanguage = AppSettings & { language: Language };

/** Native (endonym) name of a language, e.g. "Deutsch", "polski" — for the language picker. */
export function languageName(code: Language): string {
  return UI_LANGUAGES[code].nativeName;
}

/** All available UI languages, sorted by their native name. Drives the language picker. */
export const LANGUAGES = [...supportedLanguages].sort((a, b) => languageName(a).localeCompare(languageName(b)));

export function normalizeLanguage(value: unknown): Language {
  return normalizeLanguageCode(value);
}

export function browserLanguage(values: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages): Language {
  for (const value of values) {
    const normalized = value.toLowerCase();
    const exact = supportedLanguages.find((candidate) => candidate.toLowerCase() === normalized);
    if (exact) return exact;
    const base = normalized.split("-")[0];
    const matchingBase = supportedLanguages.find((candidate) => UI_LANGUAGES[candidate].base === base);
    if (matchingBase) return matchingBase;
  }
  return "en";
}

type TParams = Record<string, string | number>;

function interpolate(template: string, params?: TParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in params ? String(params[key]) : match));
}

/** Playlist-icon label for the current language, falling back to the id split into words. */
function resolveIconLabel(language: Language, id: string): string {
  return localeFor(language).iconLabels[id] ?? id.replace(/([a-z])([A-Z])/g, "$1 $2");
}

type I18nValue = {
  ready: boolean;
  language: Language;
  setLanguage: (language: Language) => Promise<void>;
  timeZone: string;
  setTimeZone: (timeZone: string) => Promise<void>;
  t: (key: I18nKey, params?: TParams) => string;
  bucketLabel: (bucket: Bucket) => string;
  iconLabel: (id: string) => string;
  locale: string;
};

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const publicShare = typeof window !== "undefined" && isPublicSharePath(window.location.pathname);
  const [ready, setReady] = useState(false);
  const [language, setLanguageState] = useState<Language>(() => publicShare ? browserLanguage() : normalizeLanguage(localStorage.getItem(LANGUAGE_KEY)));
  const [timeZone, setTimeZoneState] = useState(DEFAULT_TIME_ZONE);

  const loadAppSettings = useCallback((fresh = false) => {
    return api
      .bootstrapSettings({ fresh })
      .then(async (r) => {
        const next = normalizeLanguage(r.settings.language);
        await loadLocale(next);
        setLanguageState(next);
        setTimeZoneState(normalizeTimeZone(r.settings.timezone));
        localStorage.setItem(LANGUAGE_KEY, next);
        document.documentElement.lang = next;
      })
      .catch(async () => {
        const storedLanguage = normalizeLanguage(localStorage.getItem(LANGUAGE_KEY));
        try {
          await loadLocale(storedLanguage);
          setLanguageState(storedLanguage);
          document.documentElement.lang = storedLanguage;
        } catch {
          setLanguageState("en");
          localStorage.setItem(LANGUAGE_KEY, "en");
          document.documentElement.lang = "en";
        }
      })
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (publicShare) {
      const next = browserLanguage();
      void loadLocale(next)
        .then(() => {
          setLanguageState(next);
          document.documentElement.lang = next;
        })
        .catch(() => {
          setLanguageState("en");
          document.documentElement.lang = "en";
        })
        .finally(() => setReady(true));
      return;
    }
    void loadAppSettings();
    return subscribe("app-settings-changed", () => { void loadAppSettings(true); });
  }, [loadAppSettings, publicShare]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback(async (next: Language) => {
    await loadLocale(next);
    setLanguageState(next);
    if (publicShare) return;
    localStorage.setItem(LANGUAGE_KEY, next);
    await api.updateSettings({ language: next });
  }, [publicShare]);

  const setTimeZone = useCallback(async (next: string) => {
    const normalized = normalizeTimeZone(next);
    if (publicShare) {
      setTimeZoneState(normalized);
      return;
    }
    await api.updateSettings({ timezone: normalized });
    setTimeZoneState(normalized);
  }, [publicShare]);

  const value = useMemo<I18nValue>(() => ({
    ready,
    language,
    setLanguage,
    timeZone,
    setTimeZone,
    t: (key, params) => interpolate(localeFor(language).messages[key], params),
    bucketLabel: (bucket) => localeFor(language).buckets[bucket],
    iconLabel: (id) => resolveIconLabel(language, id),
    locale: LOCALE_TAGS[language],
  }), [language, ready, setLanguage, setTimeZone, timeZone]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}

// --- Locale-aware formatters ---
// Word-level differences (pluralized nouns) come from each locale's `format`
// section; everything else is handled generically by the Intl APIs below, so no
// new language needs to touch this file.

export function formatVideoCount(n: number, language: Language): string {
  return localeFormats[language].videoCount(n);
}

/** Normalize YouTube's localized/raw playlist counts (for example
 * "7 videos" or "1.2K videos") before applying the app's own plural rules. */
export function formatPlaylistVideoCount(value: string | number, language: Language): string {
  if (typeof value === "number") return formatVideoCount(value, language);
  const compact = value.trim().toUpperCase().match(/([\d.,]+)\s*([KMB])/);
  const factor = compact?.[2] === "K" ? 1_000 : compact?.[2] === "M" ? 1_000_000 : compact?.[2] === "B" ? 1_000_000_000 : 1;
  const count = compact
    ? Math.round(Number(compact[1].replace(",", ".")) * factor)
    : Number(value.replace(/\D/g, ""));
  return count ? formatVideoCount(count, language) : value;
}

export function formatAddedVideos(n: number, language: Language): string {
  return localeFormats[language].addedVideos(n);
}

export function formatChannelCount(n: number, language: Language): string {
  return localeFormats[language].channelCount(n);
}

export function formatPlaylistCount(n: number, language: Language): string {
  return localeFormats[language].playlistCount(n);
}

export function formatHistoryEntryCount(n: number, language: Language): string {
  return localeFormats[language].historyEntryCount(n);
}

/** Bare time unit agreeing with `n` — for the feed age-limit selects. */
export function formatAgeUnit(n: number, unit: "days" | "weeks" | "months" | "years", language: Language): string {
  return localeFormats[language].ageUnit(n, unit);
}

export function compactNumber(value: number | null, language: Language): string {
  if (value == null) return "";
  return new Intl.NumberFormat(LOCALE_TAGS[language], { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function formatViewsCount(views: number | null, language: Language): string {
  if (views == null) return "";
  return `${compactNumber(views, language)} ${localeFor(language).messages.views}`;
}

export function formatTimeAgo(iso: string | null, language: Language, now = new Date()): string {
  if (!iso) return "";
  const from = parseAppTimestamp(iso);
  const diffMs = now.getTime() - from.getTime();
  if (!Number.isFinite(diffMs)) return "";
  if (Math.abs(diffMs) < 60_000) {
    return localeFor(language).messages.notificationJustNow.toLocaleLowerCase(LOCALE_TAGS[language]);
  }
  const min = Math.floor(diffMs / 60_000);
  const h = Math.floor(min / 60);
  const d = Math.floor(h / 24);
  const months = (now.getUTCFullYear() - from.getUTCFullYear()) * 12
    + now.getUTCMonth() - from.getUTCMonth()
    - (now.getUTCDate() < from.getUTCDate() ? 1 : 0);

  const [value, unit]: [number, Intl.RelativeTimeFormatUnit] =
    min < 60 ? [min, "minute"]
    : h < 24 ? [h, "hour"]
    : d < 30 ? [d, "day"]
    : months < 12 ? [Math.max(1, months), "month"]
    : [Math.floor(months / 12), "year"];

  return new Intl.RelativeTimeFormat(LOCALE_TAGS[language], { numeric: "always", style: "short" }).format(-value, unit);
}

/** Format a pre-parsed "time ago" pair (e.g. from YouTube search results) in the UI language. */
export function formatPublishedAgo(published: { value: number; unit: Intl.RelativeTimeFormatUnit } | null, language: Language): string {
  if (!published || !Number.isFinite(published.value)) return "";
  return new Intl.RelativeTimeFormat(LOCALE_TAGS[language], { numeric: "always", style: "short" }).format(-published.value, published.unit);
}
