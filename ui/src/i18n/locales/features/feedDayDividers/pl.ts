import type { feedDayDividersEn } from "./en";

export const feedDayDividersPl: Record<keyof typeof feedDayDividersEn, string> = {
  feedDayDividers: "Separatory dni na feedzie",
  feedDayDividersHint: "Dzieli feed według dni z ostatniego tygodnia (data publikacji, a przy sortowaniu po pojawieniu się data pojawienia). Starsze filmy trafiają do sekcji „Wcześniej”.",
  feedDayToday: "Dzisiaj",
  feedDayYesterday: "Wczoraj",
  feedDayBeforeYesterday: "Przedwczoraj",
  feedDayWeekday0: "W niedzielę",
  feedDayWeekday1: "W poniedziałek",
  feedDayWeekday2: "We wtorek",
  feedDayWeekday3: "W środę",
  feedDayWeekday4: "W czwartek",
  feedDayWeekday5: "W piątek",
  feedDayWeekday6: "W sobotę",
  feedDayEarlier: "Wcześniej",
};
