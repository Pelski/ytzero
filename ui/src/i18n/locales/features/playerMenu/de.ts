import type { playerMenuEn } from "./en";

export const playerMenuDe: Record<keyof typeof playerMenuEn, string> = {
  playerSettings: "Einstellungen",
  playerQuality: "Qualität",
  playerQualityAuto: "Auto",
  playerQualityPreferAv1: "AV1 bevorzugen",
  playerQualityPreferAv1Hint: "Kleinere Streams bei gleicher Auflösung. Erfordert einen Browser, der AV1 dekodieren kann.",
  playerQualityUnavailable: "Keine weiteren Qualitäten verfügbar",
  playerAudioTrack: "Tonspur",
  playerAudioTrackOriginal: "{language} (Original)",
  playerSleepTimer: "Schlaftimer",
  playerSleepOff: "Aus",
  playerSleepMinutes: "{count} Min.",
  playerSleepMinutesLeft: "Noch {count} Min.",
  playerSleepEndOfVideo: "Ende des Videos",
  playerStableVolume: "Gleichbleibende Lautstärke",
  playerVoiceBoost: "Stimmverstärkung",
};
