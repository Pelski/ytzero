import type { feedDayDividersEn } from "./en";

export const feedDayDividersFr: Record<keyof typeof feedDayDividersEn, string> = {
  feedDayDividers: "Séparateurs par jour dans le flux",
  feedDayDividersHint: "Regroupe le flux par jour sur la dernière semaine (date de publication ou, en tri par arrivée, date de première apparition). Les vidéos plus anciennes sont rangées sous « Plus tôt ».",
  feedDayToday: "Aujourd'hui",
  feedDayYesterday: "Hier",
  feedDayBeforeYesterday: "Avant-hier",
  feedDayWeekday0: "Dimanche",
  feedDayWeekday1: "Lundi",
  feedDayWeekday2: "Mardi",
  feedDayWeekday3: "Mercredi",
  feedDayWeekday4: "Jeudi",
  feedDayWeekday5: "Vendredi",
  feedDayWeekday6: "Samedi",
  feedDayEarlier: "Plus tôt",
};
