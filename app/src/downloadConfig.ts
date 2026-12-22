import { chmodSync, copyFileSync, existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { database } from "./database";
import { DB_PATH, getSetting, setSetting } from "./db";
import { log } from "./logger";
import { denoRuntimeArgs, selectDenoRuntime } from "./ytdlpJavascriptRuntime";
export { DL_DEFAULTS, DOWNLOADS_ADMIN_SETTING_KEYS } from "./downloadSettings";
export type { DlSettings, DownloadSettingDefinition, DownloadSettingValue } from "./downloadSettings";
export { dlEnabled, dlSettings, downloadSettings, migrateDownloadsFromPlugin, profileDownloadsEnabled, setDownloadSettings, setProfileDownloadsEnabled, trickplaySettings } from "./downloadSettingsStore";


// Files land in one global directory: a video downloaded once serves every
// profile. Retention below is the only thing that removes them.
export const DOWNLOADS_DIR = process.env.DOWNLOADS_DIR ?? resolve(import.meta.dir, "../../data/downloads");
mkdirSync(DOWNLOADS_DIR, { recursive: true });
const DOWNLOAD_COOKIES_DIR = process.env.DOWNLOAD_COOKIES_DIR ?? resolve(dirname(DB_PATH), "../download-cookies");
const LEGACY_DOWNLOAD_COOKIES_FILE = process.env.LEGACY_DOWNLOAD_COOKIES_FILE ?? resolve(import.meta.dir, "../../data/yt-dlp-cookies.txt");
mkdirSync(DOWNLOAD_COOKIES_DIR, { recursive: true });
const MAX_COOKIES_BYTES = 4 * 1024 * 1024;
export const YTDLP = process.env.YTDLP_PATH ?? "yt-dlp";

// Resolve once before any extractor command is built. GUI/dev-server PATHs can
// find an obsolete ~/.deno/bin installation before a working package-manager
// version. Pass the chosen executable explicitly instead of changing PATH.
const ytdlpJavascriptRuntime = await selectDenoRuntime(
  (process.env.PATH ?? "").split(delimiter).filter(Boolean)
    .map((directory) => Bun.which("deno", { PATH: directory })).filter((path): path is string => path !== null),
  async (path) => {
    const proc = Bun.spawn([path, "--version"], { stdout: "pipe", stderr: "ignore" });
    const timer = setTimeout(() => { try { proc.kill(); } catch {} }, 2000);
    try {
      const out = await new Response(proc.stdout).text();
      return (await proc.exited) === 0 ? out : null;
    } finally { clearTimeout(timer); }
  },
);


export function downloadCookiesFile(userId: number) {
  if (!Number.isInteger(userId) || userId <= 0) throw new Error("invalid profile id");
  return join(DOWNLOAD_COOKIES_DIR, `${userId}.txt`);
}

/** Cookie jars are deliberately stored outside the settings database, one per
 * profile, so they are never returned by a settings API or portable backup. */
export function downloadCookiesConfigured(userId: number) {
  return existsSync(downloadCookiesFile(userId));
}

/** Build an argv list for metadata-only features that share yt-dlp and its
 * optional cookie jar without exposing the cookie path outside this module. */
export function ytdlpCommand(userId: number, args: string[], useCookies = false): string[] {
  return [YTDLP, ...ytdlpAttemptArgs(args, useCookies, useCookies && downloadCookiesConfigured(userId) ? downloadCookiesFile(userId) : null)];
}

/** Newer yt-dlp builds add a `tv_samsung` player client whose googlevideo URLs
 * answer 403 until their `available_at`, seconds after yt-dlp exits, so direct
 * playback stalled at start. Excluding it is a no-op on versions without that
 * client: yt-dlp ignores an excluded client it never requests. Every lookup
 * (direct, progressive, download) shares this exclusion. */
export const YTDLP_PLAYER_CLIENT_ARGS = "youtube:player_client=default,-tv_samsung";

/** yt-dlp keeps one argument set per extractor, so a second `youtube:` flag
 * would replace (not extend) one the caller already passed, such as the
 * comments sort and limit. Fold the player client into an existing value. */
function withPlayerClientArgs(args: string[]): string[] {
  const result = [...args];
  const index = result.findIndex((arg, i) => arg === "--extractor-args" && /^youtube:/.test(result[i + 1] ?? ""));
  if (index >= 0) {
    result[index + 1] = `${result[index + 1]};${YTDLP_PLAYER_CLIENT_ARGS.slice("youtube:".length)}`;
  } else {
    result.push("--extractor-args", YTDLP_PLAYER_CLIENT_ARGS);
  }
  return result;
}

/** The bundled PO-token plugin is deliberately opt-in per anonymous command.
 * This keeps it out of cookie-backed attempts and native installs that did not
 * opt into the image-provided paths. */
export function ytdlpAttemptArgs(args: string[], useCookies: boolean, cookieFile: string | null = null): string[] {
  const result = [...withPlayerClientArgs(args), ...denoRuntimeArgs(ytdlpJavascriptRuntime)];
  if (useCookies && cookieFile) result.push("--cookies", cookieFile);
  if (!useCookies) {
    const pluginDir = process.env.YTDLP_BGUTIL_PLUGIN_DIR;
    const serverHome = process.env.YTDLP_BGUTIL_SERVER_HOME;
    if (pluginDir && serverHome) {
      result.push("--plugin-dirs", pluginDir, "--extractor-args", `youtubepot-bgutilscript:server_home=${serverHome}`);
    }
  }
  return result;
}

export function saveDownloadCookies(userId: number, contents: string) {
  if (!contents.trim()) throw new Error("cookies file is empty");
  if (new TextEncoder().encode(contents).byteLength > MAX_COOKIES_BYTES) {
    throw new Error("cookies file is too large");
  }
  const normalized = contents.replace(/^\uFEFF/, "");
  if (!/^# (?:(?:Netscape )?HTTP Cookie File|Netscape Cookie File)\b/m.test(normalized)) {
    throw new Error("cookies must be in Netscape cookies.txt format");
  }
  const destination = downloadCookiesFile(userId);
  const temporary = `${destination}.tmp`;
  writeFileSync(temporary, normalized, { mode: 0o600 });
  renameSync(temporary, destination);
  try { chmodSync(destination, 0o600); } catch { /* unsupported on some hosts */ }
}

export function removeDownloadCookies(userId: number) {
  const path = downloadCookiesFile(userId);
  if (existsSync(path)) unlinkSync(path);
}

/** Move the former instance-wide cookie jar into each existing profile once.
 * Copying preserves the old behavior immediately; profiles can then replace or
 * remove their own secret independently. */
export async function migrateLegacyDownloadCookies() {
  if (getSetting("downloads_profile_cookies_migrated") === "1") return;
  if (existsSync(LEGACY_DOWNLOAD_COOKIES_FILE)) {
    const users = await database.prepare("SELECT id FROM users").all() as { id: number }[];
    for (const user of users) {
      const destination = downloadCookiesFile(user.id);
      if (!existsSync(destination)) copyFileSync(LEGACY_DOWNLOAD_COOKIES_FILE, destination);
      try { chmodSync(destination, 0o600); } catch { /* unsupported on some hosts */ }
    }
    unlinkSync(LEGACY_DOWNLOAD_COOKIES_FILE);
  }
  setSetting("downloads_profile_cookies_migrated", "1");
}


// ---------- yt-dlp binary ----------

let ytdlpVersion: string | null | undefined;
let warnedAboutMissingRuntime = false;

export function invalidateYtdlpStatus(): void {
  ytdlpVersion = undefined;
}

/** Deno is yt-dlp's recommended and default-enabled EJS challenge runtime. */
export async function ytdlpJavascriptRuntimeStatus(): Promise<string | null> {
  if (!ytdlpJavascriptRuntime && !warnedAboutMissingRuntime) {
    warnedAboutMissingRuntime = true;
    log.warn("downloads.ytdlp_js_runtime_missing", {
      runtime: "deno",
      minimumVersion: "2.3.0",
      impact: "YouTube JavaScript challenges may make downloads, streaming, audio, subtitles, transcripts, and comments unavailable",
    });
  }
  return ytdlpJavascriptRuntime?.version ?? null;
}

export async function ytdlpStatus(): Promise<string | null> {
  if (ytdlpVersion !== undefined) return ytdlpVersion;
  try {
    const proc = Bun.spawn([YTDLP, "--version"], { stdout: "pipe", stderr: "ignore" });
    const out = await new Response(proc.stdout).text();
    ytdlpVersion = (await proc.exited) === 0 ? out.trim() : null;
  } catch {
    ytdlpVersion = null;
  }
  if (!ytdlpVersion) log.warn("downloads.ytdlp_missing", { path: YTDLP });
  return ytdlpVersion;
}
