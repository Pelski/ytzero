import type { audioTrackEn } from "./en";

export const audioTrackJa: Record<keyof typeof audioTrackEn, string> = {
  audioTrackPreference: "音声トラック",
  audioTrackPreferenceHint: "吹き替え音声がある動画で、再生・ストリーミング・ダウンロードに使う音声。ダウンロード済みファイルの音声は後から切り替えられません。",
  audioTrackPreferenceDubbed: "自分の言語の吹き替え ({language})",
  audioTrackPreferenceOriginal: "オリジナル音声",
};
