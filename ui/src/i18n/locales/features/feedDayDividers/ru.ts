import type { feedDayDividersEn } from "./en";

export const feedDayDividersRu: Record<keyof typeof feedDayDividersEn, string> = {
  feedDayDividers: "Разделители по дням в ленте",
  feedDayDividersHint: "Группирует ленту по дням за последнюю неделю (по дате публикации или, при сортировке по поступлению, по дате появления). Более старые видео попадают в раздел «Ранее».",
  feedDayToday: "Сегодня",
  feedDayYesterday: "Вчера",
  feedDayBeforeYesterday: "Позавчера",
  feedDayWeekday0: "В воскресенье",
  feedDayWeekday1: "В понедельник",
  feedDayWeekday2: "Во вторник",
  feedDayWeekday3: "В среду",
  feedDayWeekday4: "В четверг",
  feedDayWeekday5: "В пятницу",
  feedDayWeekday6: "В субботу",
  feedDayEarlier: "Ранее",
};
