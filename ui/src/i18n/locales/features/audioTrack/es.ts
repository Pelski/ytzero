import type { audioTrackEn } from "./en";

export const audioTrackEs: Record<keyof typeof audioTrackEn, string> = {
  audioTrackPreference: "Pista de audio",
  audioTrackPreferenceHint: "Qué audio se reproduce, se transmite y se guarda en las descargas cuando un vídeo tiene pistas dobladas. El audio guardado en un archivo descargado no se puede cambiar después.",
  audioTrackPreferenceDubbed: "Doblaje en mi idioma ({language})",
  audioTrackPreferenceOriginal: "Audio original",
};
