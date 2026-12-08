import type { playerMenuEn } from "./en";

export const playerMenuPtBr: Record<keyof typeof playerMenuEn, string> = {
  playerSettings: "Configurações",
  playerQuality: "Qualidade",
  playerQualityAuto: "Automática",
  playerQualityPreferAv1: "Preferir AV1",
  playerQualityPreferAv1Hint: "Streams menores na mesma resolução. Requer um navegador que decodifique AV1.",
  playerQualityUnavailable: "Nenhuma outra qualidade disponível",
  playerAudioTrack: "Faixa de áudio",
  playerAudioTrackOriginal: "{language} (original)",
  playerSleepTimer: "Timer de desligamento",
  playerSleepOff: "Desativado",
  playerSleepMinutes: "{count} min",
  playerSleepMinutesLeft: "{count} min restantes",
  playerSleepEndOfVideo: "Fim do vídeo",
  playerStableVolume: "Volume estável",
  playerVoiceBoost: "Realce de voz",
};
