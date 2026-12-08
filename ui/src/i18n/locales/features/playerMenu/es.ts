import type { playerMenuEn } from "./en";

export const playerMenuEs: Record<keyof typeof playerMenuEn, string> = {
  playerSettings: "Ajustes",
  playerQuality: "Calidad",
  playerQualityAuto: "Automática",
  playerQualityPreferAv1: "Preferir AV1",
  playerQualityPreferAv1Hint: "Transmisiones más ligeras con la misma resolución. Requiere un navegador que pueda decodificar AV1.",
  playerQualityUnavailable: "No hay otras calidades disponibles",
  playerAudioTrack: "Pista de audio",
  playerAudioTrackOriginal: "{language} (original)",
  playerSleepTimer: "Temporizador de apagado",
  playerSleepOff: "Desactivado",
  playerSleepMinutes: "{count} min",
  playerSleepMinutesLeft: "Quedan {count} min",
  playerSleepEndOfVideo: "Al final del vídeo",
  playerStableVolume: "Volumen estable",
  playerVoiceBoost: "Realce de voz",
};
