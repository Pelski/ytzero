import type { playerMenuEn } from "./en";

export const playerMenuRu: Record<keyof typeof playerMenuEn, string> = {
  playerSettings: "Настройки",
  playerQuality: "Качество",
  playerQualityAuto: "Авто",
  playerQualityPreferAv1: "Предпочитать AV1",
  playerQualityPreferAv1Hint: "Поток меньше при том же разрешении. Нужен браузер с поддержкой AV1.",
  playerQualityUnavailable: "Других вариантов качества нет",
  playerAudioTrack: "Звуковая дорожка",
  playerAudioTrackOriginal: "{language} (оригинал)",
  playerSleepTimer: "Таймер сна",
  playerSleepOff: "Выкл.",
  playerSleepMinutes: "{count} мин",
  playerSleepMinutesLeft: "Осталось {count} мин",
  playerSleepEndOfVideo: "Конец видео",
  playerStableVolume: "Стабильная громкость",
  playerVoiceBoost: "Усиление голоса",
};
