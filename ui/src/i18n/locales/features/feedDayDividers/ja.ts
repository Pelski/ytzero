import type { feedDayDividersEn } from "./en";

export const feedDayDividersJa: Record<keyof typeof feedDayDividersEn, string> = {
  feedDayDividers: "フィードの日付区切り",
  feedDayDividersHint: "過去1週間のフィードを日ごとに区切ります（公開日、または到着順の並べ替えでは初めて表示された日）。それより古い動画は「それ以前」にまとめられます。",
  feedDayToday: "今日",
  feedDayYesterday: "昨日",
  feedDayBeforeYesterday: "一昨日",
  feedDayWeekday0: "日曜日",
  feedDayWeekday1: "月曜日",
  feedDayWeekday2: "火曜日",
  feedDayWeekday3: "水曜日",
  feedDayWeekday4: "木曜日",
  feedDayWeekday5: "金曜日",
  feedDayWeekday6: "土曜日",
  feedDayEarlier: "それ以前",
};
