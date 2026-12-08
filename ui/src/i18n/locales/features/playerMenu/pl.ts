import type { playerMenuEn } from "./en";

export const playerMenuPl: Record<keyof typeof playerMenuEn, string> = {
  playerSettings: "Ustawienia",
  playerQuality: "Jakość",
  playerQualityAuto: "Auto",
  playerQualityPreferAv1: "Preferuj AV1",
  playerQualityPreferAv1Hint: "Mniejsze strumienie w tej samej rozdzielczości. Wymaga przeglądarki, która potrafi dekodować AV1.",
  playerQualityUnavailable: "Brak innych jakości",
  playerAudioTrack: "Ścieżka dźwiękowa",
  playerAudioTrackOriginal: "{language} (oryginał)",
  playerSleepTimer: "Wyłącznik czasowy",
  playerSleepOff: "Wyłączony",
  playerSleepMinutes: "{count} min",
  playerSleepMinutesLeft: "Zostało {count} min",
  playerSleepEndOfVideo: "Koniec filmu",
  playerStableVolume: "Stała głośność",
  playerVoiceBoost: "Wzmocnienie głosu",
};
