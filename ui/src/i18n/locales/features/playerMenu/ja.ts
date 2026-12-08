import type { playerMenuEn } from "./en";

export const playerMenuJa: Record<keyof typeof playerMenuEn, string> = {
  playerSettings: "設定",
  playerQuality: "画質",
  playerQualityAuto: "自動",
  playerQualityPreferAv1: "AV1 を優先",
  playerQualityPreferAv1Hint: "同じ解像度でストリームが小さくなります。AV1 をデコードできるブラウザが必要です。",
  playerQualityUnavailable: "他の画質はありません",
  playerAudioTrack: "音声トラック",
  playerAudioTrackOriginal: "{language}（オリジナル）",
  playerSleepTimer: "スリープタイマー",
  playerSleepOff: "オフ",
  playerSleepMinutes: "{count}分",
  playerSleepMinutesLeft: "残り{count}分",
  playerSleepEndOfVideo: "動画の終了時",
  playerStableVolume: "音量の安定化",
  playerVoiceBoost: "音声強調",
};
