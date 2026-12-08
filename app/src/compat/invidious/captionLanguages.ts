import { getUserSetting } from "../../db";
import { resolvePlaybackLanguage } from "../../../../shared/uiLanguages";

/** The caption languages a profile would pick in the web player, for auto-caption matching. */
export function captionPreferences(userId: number): string[] {
  const language = getUserSetting(userId, "language");
  const preferred = [
    resolvePlaybackLanguage(getUserSetting(userId, "player_cc_lang"), language),
    resolvePlaybackLanguage(getUserSetting(userId, "player_hl"), language),
  ].filter((code): code is string => typeof code === "string" && code.length > 0);
  return [...new Set(preferred.flatMap((code) => [code, code.split("-")[0]]))];
}
