import type { playerMenuEn } from "./en";

export const playerMenuFr: Record<keyof typeof playerMenuEn, string> = {
  playerSettings: "Paramètres",
  playerQuality: "Qualité",
  playerQualityAuto: "Auto",
  playerQualityPreferAv1: "Préférer l’AV1",
  playerQualityPreferAv1Hint: "Flux plus légers à résolution égale. Nécessite un navigateur capable de décoder l’AV1.",
  playerQualityUnavailable: "Aucune autre qualité disponible",
  playerAudioTrack: "Piste audio",
  playerAudioTrackOriginal: "{language} (original)",
  playerSleepTimer: "Minuterie de veille",
  playerSleepOff: "Désactivée",
  playerSleepMinutes: "{count} min",
  playerSleepMinutesLeft: "{count} min restantes",
  playerSleepEndOfVideo: "Fin de la vidéo",
  playerStableVolume: "Volume stable",
  playerVoiceBoost: "Amplification de la voix",
};
