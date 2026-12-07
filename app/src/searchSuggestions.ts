import { normalizeLanguage, UI_LANGUAGES } from "../../shared/uiLanguages";
import { getPluginSettings, pluginEnabled } from "./plugins";

const cache = new Map<string, { expiresAt: number; suggestions: string[] }>();
const CACHE_TTL_MS = 60_000;
const CACHE_LIMIT = 100;

/** The only typing-time external request; the plugin remains disabled by default. */
export async function searchQuerySuggestions(query: string, userId: number, language: string | null, signal?: AbortSignal): Promise<string[]> {
  if (!pluginEnabled("search-suggest")) return [];
  const { settings } = await getPluginSettings(userId, "search-suggest");
  const selected = settings.language;
  const code = typeof selected === "string" && selected !== "auto" ? selected : normalizeLanguage(language);
  const hl = UI_LANGUAGES[normalizeLanguage(code)].base;
  const key = `${hl}:${query.toLocaleLowerCase()}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.suggestions.slice(0, Number(settings.limit));

  const url = new URL("https://suggestqueries.google.com/complete/search");
  url.searchParams.set("client", "firefox");
  url.searchParams.set("hl", hl);
  url.searchParams.set("q", query);
  try {
    const response = await fetch(url, { signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(1500)]) });
    if (!response.ok) return [];
    const data: unknown = await response.json();
    if (!Array.isArray(data) || !Array.isArray(data[1])) return [];
    const suggestions = data[1].filter((value: unknown): value is string => typeof value === "string" && value.length <= 200).slice(0, 10);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, suggestions });
    return suggestions.slice(0, Number(settings.limit));
  } catch {
    // A blocked or unreachable YouTube suggestion service must not hide local channels.
    return [];
  }
}
