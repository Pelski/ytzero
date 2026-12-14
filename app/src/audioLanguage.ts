import { getUserSetting } from "./db";
import { normalizeLanguage } from "../../shared/uiLanguages";
import { dubbedAudioLanguage } from "../../shared/audioTrackPreference";

/** The dubbed-track language a profile asks for, or null when it wants the original audio. */
export function preferredAudioLanguage(userId: number): string | null {
  return dubbedAudioLanguage(getUserSetting(userId, "audio_track"), normalizeLanguage(getUserSetting(userId, "language")));
}

/** Without a language yt-dlp ranks the original track first, so the plain pair keeps the source audio. */
export function preferDubbedAudio(pair: string, audio: string, language: string | null, fallback: string): string {
  const plain = `${pair}+${audio}${fallback ? `/${fallback}` : ""}`;
  return language ? `${pair}+${audio}[language^=${language}]/${plain}` : plain;
}
