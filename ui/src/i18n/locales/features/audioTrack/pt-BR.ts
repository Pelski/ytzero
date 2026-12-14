import type { audioTrackEn } from "./en";

export const audioTrackPtBr: Record<keyof typeof audioTrackEn, string> = {
  audioTrackPreference: "Faixa de áudio",
  audioTrackPreferenceHint: "Qual áudio é reproduzido, transmitido e salvo nos downloads quando um vídeo tem faixas dubladas. O áudio salvo em um arquivo baixado não pode ser trocado depois.",
  audioTrackPreferenceDubbed: "Dublagem no meu idioma ({language})",
  audioTrackPreferenceOriginal: "Áudio original",
};
