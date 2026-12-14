import type { audioTrackEn } from "./en";

export const audioTrackPl: Record<keyof typeof audioTrackEn, string> = {
  audioTrackPreference: "Ścieżka dźwiękowa",
  audioTrackPreferenceHint: "Który dźwięk jest odtwarzany, streamowany i zapisywany w pobranych plikach, gdy film ma dubbing. Dźwięku zapisanego w pobranym pliku nie da się później zmienić.",
  audioTrackPreferenceDubbed: "Dubbing w moim języku ({language})",
  audioTrackPreferenceOriginal: "Oryginalny dźwięk",
};
