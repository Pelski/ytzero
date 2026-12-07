import { getUserSetting } from "./db";
import { normalizeLanguage } from "../../shared/uiLanguages";

/** yt-dlp tags translated tracks with a language plus optional region (fr-FR). */
export function preferredAudioLanguage(userId: number): string {
  return normalizeLanguage(getUserSetting(userId, "language")).split("-")[0];
}

export function preferDubbedAudio(pair: string, audio: string, language: string, fallback: string): string {
  const dub = `${pair}+${audio}[language^=${language}]`;
  return `${dub}/${pair}+${audio}${fallback ? `/${fallback}` : ""}`;
}
