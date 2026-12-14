import type { audioTrackEn } from "./en";

export const audioTrackHu: Record<keyof typeof audioTrackEn, string> = {
  audioTrackPreference: "Hangsáv",
  audioTrackPreferenceHint: "Melyik hang szól, streamelődik és kerül a letöltésekbe, ha a videónak szinkronizált hangsávjai vannak. A letöltött fájlba mentett hangot később nem lehet átváltani.",
  audioTrackPreferenceDubbed: "Szinkron a nyelvemen ({language})",
  audioTrackPreferenceOriginal: "Eredeti hang",
};
