/**
 * Locale-aware readers for the short texts YouTube renders per `hl`: counts
 * ("1,2 k", "620 Tsd.", "1 234"), relative publish times ("hace 3 días") and
 * "video unavailable" wording. One table row per supported UI language (see
 * shared/uiLanguages.ts) so adding a language is a data change.
 */

export interface PublishedAgo {
  value: number;
  unit: "second" | "minute" | "hour" | "day" | "week" | "month" | "year";
}

// --- Counts ---------------------------------------------------------------

/** Word suffixes (lowercase, without trailing dot) mapped to their multiplier.
 * "mil m" must stay a separate, longer entry: Spanish "1,2 mil M" is 1.2 billion. */
const WORD_SUFFIXES: Record<string, number> = {
  // en / fr / generic
  k: 1e3, m: 1e6, b: 1e9, md: 1e9,
  // pl
  tys: 1e3, mln: 1e6, mld: 1e9,
  // de
  tsd: 1e3, mio: 1e6, mrd: 1e9,
  // es
  mil: 1e3, "mil m": 1e9,
  // pt-BR
  mi: 1e6, bi: 1e9,
  // hu (ezer, millió, milliárd)
  e: 1e3,
  // ru
  "тыс": 1e3, "млн": 1e6, "млрд": 1e9,
};

/** CJK counters attach directly to the digits and to the following noun. */
const CJK_SUFFIXES: Record<string, number> = { "千": 1e3, "万": 1e4, "億": 1e8 };

const WORD_SUFFIX = /(\d+(?:[.,]\d+)?)\s*(mil\s*m|mil|mln|mld|mrd|mio|tsd|tys|md|mi|bi|k|m|b|e|млрд|млн|тыс)\.?(?![\p{L}\p{M}])/iu;
const CJK_SUFFIX = /(\d+(?:[.,]\d+)?)\s*([千万億])/u;
// Digit groups of exactly three joined by space / NBSP / narrow NBSP / dot / comma.
const GROUPED_NUMBER = /\d{1,3}(?:[\s\u00a0\u202f.,]\d{3})+(?!\d)|\d+/;

/**
 * Parse an abbreviated or full view/subscriber count returned by YouTube.
 * Handles "4.7M", "4,7 M", "620 Tsd.", "1,2 тыс.", "1,2 mil M", "1.2万",
 * "4.700.000", "4,700,000" and grouped "1 234".
 */
export function parseAbbreviatedCount(text: string): number | null {
  const cjk = text.match(CJK_SUFFIX);
  const word = cjk ? null : text.match(WORD_SUFFIX);
  const hit = cjk ?? word;
  if (hit) {
    const value = parseFloat(hit[1].replace(",", "."));
    if (!Number.isFinite(value)) return null;
    const key = hit[2].toLowerCase().replace(/\s+/g, " ");
    const multiplier = cjk ? CJK_SUFFIXES[hit[2]] : WORD_SUFFIXES[key];
    const total = Math.round(value * multiplier);
    return total > 0 ? total : null;
  }

  const full = text.match(GROUPED_NUMBER)?.[0];
  if (!full) return null;
  const value = parseInt(full.replace(/\D/g, ""), 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

// --- Relative publish times -----------------------------------------------

type Unit = PublishedAgo["unit"];
type UnitRules = ReadonlyArray<readonly [RegExp, Unit]>;

interface PublishedLanguage {
  /** Captures the amount and the unit word; also rejects future ("in 3 days") wording. */
  pattern: RegExp;
  units: UnitRules;
}

// Each language accepts YouTube's long ("3 weeks ago") and compact ("3w ago",
// "3 sem.") forms. Unit words are matched exactly: compact "m" is minutes in
// English but months in fr/es/pt-BR, where minutes are "min".
const PUBLISHED_LANGUAGES: readonly PublishedLanguage[] = [
  { // en: "3 weeks ago", "1y ago", "4mo ago", "5min ago"
    pattern: /(\d+)\s*(\p{L}+)\.?\s+ago/iu,
    units: [[/^(s|secs?|seconds?)$/, "second"], [/^(m|mins?|minutes?)$/, "minute"], [/^(h|hrs?|hours?)$/, "hour"], [/^(d|days?)$/, "day"], [/^(w|wks?|weeks?)$/, "week"], [/^(mo|mos|months?)$/, "month"], [/^(y|yrs?|years?)$/, "year"]],
  },
  { // pl: "5 dni temu", "1 mies. temu"
    pattern: /(\d+)\s*(\p{L}+)\.?\s+temu/iu,
    units: [[/^sek/, "second"], [/^min/, "minute"], [/^godz/, "hour"], [/^(dzień|dni|dz)$/, "day"], [/^tyd|^tygodn|^tyg$/, "week"], [/^mies/, "month"], [/^(rok|lata|lat|r)$/, "year"]],
  },
  { // de: "vor 2 Monaten", "vor 3 Mon.", "vor 5 Std."
    pattern: /vor\s+(\d+)\s*(\p{L}+)/iu,
    units: [[/^sek/, "second"], [/^min/, "minute"], [/^(std|stunde)/, "hour"], [/^(tag|tg|t)$|^tage/, "day"], [/^wo/, "week"], [/^mon?/, "month"], [/^j(ahr)?/, "year"]],
  },
  { // fr: "il y a 3 jours", "il y a 3 m.", "il y a 3 sem.", "il y a 1 a"
    pattern: /il y a\s+(\d+)\s*(\p{L}+)/iu,
    units: [[/^(s|secs?|secondes?)$/, "second"], [/^min/, "minute"], [/^(h|heures?)$/, "hour"], [/^(j|jours?)$/, "day"], [/^sem/, "week"], [/^(m|mois)$/, "month"], [/^(a|ans?)$/, "year"]],
  },
  { // es: "hace 3 días", "hace 6 m", "Emitido hace 1 d", "hace 1 a"
    pattern: /hace\s+(\d+)\s*(\p{L}+)/iu,
    units: [[/^(s|seg|segundos?)$/, "second"], [/^min/, "minute"], [/^(h|horas?)$/, "hour"], [/^(d|d[ií]as?)$/, "day"], [/^sem/, "week"], [/^(m|mes|meses)$/, "month"], [/^(a|a[ñn]os?)$/, "year"]],
  },
  { // pt-BR: "há 3 dias", "há 3 m", "há 2 sem.", "há 1 a"
    pattern: /h[áa]\s+(\d+)\s*(\p{L}+)/iu,
    units: [[/^(s|seg|segundos?)$/, "second"], [/^min/, "minute"], [/^(h|horas?)$/, "hour"], [/^(d|dias?)$/, "day"], [/^sem/, "week"], [/^(m|m[eê]s|meses)$/, "month"], [/^(a|anos?)$/, "year"]],
  },
  { // ru: "3 дня назад", "1 г. назад", "3 мес. назад", "11 ч назад"
    pattern: /(\d+)\s*(\p{L}+)\.?\s+назад/iu,
    units: [[/^сек/, "second"], [/^мин/, "minute"], [/^ч(ас\p{L}*)?$/u, "hour"], [/^(день|дня|дней|дн|д)$/, "day"], [/^нед/, "week"], [/^мес/, "month"], [/^(год|года|лет|г)$/, "year"]],
  },
  { // ja: "3 日前", "1 か月前", "2 年前"
    pattern: /(\d+)\s*(秒|分|時間|日|週間|か月|ヶ月|カ月|ケ月|年)前/u,
    units: [[/^秒/, "second"], [/^分/, "minute"], [/^時間/, "hour"], [/^日/, "day"], [/^週/, "week"], [/月$/, "month"], [/^年/, "year"]],
  },
  { // hu: "5 napja", "3 hete", "2 hónapja", "1 évvel ezelőtt"
    pattern: /(\d+)\s*(másodperce|perce|órája|napja|hete|hónapja|éve|\p{L}+(?=\s+ezelőtt))(?![\p{L}\p{M}])/iu,
    units: [[/^másodperc/, "second"], [/^perc/, "minute"], [/^óra|^órá/, "hour"], [/^nap/, "day"], [/^h[eé]t/, "week"], [/^hó/, "month"], [/^év/, "year"]],
  },
];

/** Hungarian future forms ("3 nap múlva") carry no past marker; keep them out. */
const HU_FUTURE = /múlva/i;

export function parsePublishedTimeText(text: string | undefined): PublishedAgo | null {
  if (!text || HU_FUTURE.test(text)) return null;
  for (const language of PUBLISHED_LANGUAGES) {
    const match = text.match(language.pattern);
    if (!match) continue;
    const word = match[2].toLowerCase();
    const unit = language.units.find(([rule]) => rule.test(word))?.[1];
    if (unit) return { value: parseInt(match[1], 10), unit };
  }
  return null;
}

// --- Unavailable-video wording --------------------------------------------

/** Lowercase fragments of YouTube's "video unavailable / removed" reason per hl. */
const DELETED_VIDEO_PHRASES: readonly string[] = [
  // en
  "video unavailable", "video has been removed", "video was removed", "removed by the uploader", "removed by uploader",
  // pl
  "film niedostępny", "film jest niedostępny", "film został usunięty",
  // de
  "video nicht verfügbar",
  // fr
  "vidéo non disponible", "vidéo indisponible",
  // es
  "vídeo no disponible", "video no disponible",
  // pt-BR
  "vídeo indisponível", "video indisponível",
  // ru
  "видео недоступно",
  // ja
  "動画は利用できません",
  // hu
  "a videó nem érhető el", "a videó nem elérhető", "videó nem elérhető",
];

export function mentionsDeletedVideo(message: string): boolean {
  const text = message.toLowerCase();
  return DELETED_VIDEO_PHRASES.some((phrase) => text.includes(phrase));
}
