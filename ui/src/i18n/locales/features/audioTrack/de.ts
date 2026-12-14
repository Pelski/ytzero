import type { audioTrackEn } from "./en";

export const audioTrackDe: Record<keyof typeof audioTrackEn, string> = {
  audioTrackPreference: "Tonspur",
  audioTrackPreferenceHint: "Welcher Ton abgespielt, gestreamt und in Downloads gespeichert wird, wenn ein Video synchronisierte Tonspuren hat. Der Ton in einer heruntergeladenen Datei lässt sich später nicht mehr wechseln.",
  audioTrackPreferenceDubbed: "Synchronisation in meiner Sprache ({language})",
  audioTrackPreferenceOriginal: "Originalton",
};
