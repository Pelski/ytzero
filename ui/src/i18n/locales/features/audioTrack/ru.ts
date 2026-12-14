import type { audioTrackEn } from "./en";

export const audioTrackRu: Record<keyof typeof audioTrackEn, string> = {
  audioTrackPreference: "Звуковая дорожка",
  audioTrackPreferenceHint: "Какой звук воспроизводится, транслируется и сохраняется в загрузках, если у видео есть дублированные дорожки. Звук, сохранённый в скачанном файле, потом нельзя переключить.",
  audioTrackPreferenceDubbed: "Дубляж на моём языке ({language})",
  audioTrackPreferenceOriginal: "Оригинальный звук",
};
