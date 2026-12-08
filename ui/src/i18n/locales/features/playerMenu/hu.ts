import type { playerMenuEn } from "./en";

export const playerMenuHu: Record<keyof typeof playerMenuEn, string> = {
  playerSettings: "Beállítások",
  playerQuality: "Minőség",
  playerQualityAuto: "Automatikus",
  playerQualityPreferAv1: "AV1 előnyben",
  playerQualityPreferAv1Hint: "Kisebb adatfolyamok azonos felbontásnál. Olyan böngésző kell hozzá, amely képes AV1-et dekódolni.",
  playerQualityUnavailable: "Nincs más elérhető minőség",
  playerAudioTrack: "Hangsáv",
  playerAudioTrackOriginal: "{language} (eredeti)",
  playerSleepTimer: "Elalvási időzítő",
  playerSleepOff: "Ki",
  playerSleepMinutes: "{count} perc",
  playerSleepMinutesLeft: "{count} perc van hátra",
  playerSleepEndOfVideo: "A videó végén",
  playerStableVolume: "Állandó hangerő",
  playerVoiceBoost: "Hangerősítés",
};
