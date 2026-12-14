import type { audioTrackEn } from "./en";

export const audioTrackFr: Record<keyof typeof audioTrackEn, string> = {
  audioTrackPreference: "Piste audio",
  audioTrackPreferenceHint: "Quel audio est lu, diffusé et enregistré dans les téléchargements quand une vidéo a des pistes doublées. L’audio enregistré dans un fichier téléchargé ne peut plus être changé ensuite.",
  audioTrackPreferenceDubbed: "Doublage dans ma langue ({language})",
  audioTrackPreferenceOriginal: "Audio original",
};
