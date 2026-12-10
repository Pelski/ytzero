import { describe, expect, test } from "bun:test";
import { mentionsDeletedVideo, parseAbbreviatedCount, parsePublishedTimeText, type PublishedAgo } from "./youtubeLocaleText";

describe("parseAbbreviatedCount per language", () => {
  test.each([
    ["1 234 vues", 1_234],
    ["1 234 567 просмотров", 1_234_567],
    ["620 Tsd. Abonnenten", 620_000],
    ["1,5 Mio. Aufrufe", 1_500_000],
    ["2,1 Mrd.", 2_100_000_000],
    ["12 tys. wyświetleń", 12_000],
    ["3,4 mln subskrybentów", 3_400_000],
    ["1,2 mld", 1_200_000_000],
    ["3,2 Md de vues", 3_200_000_000],
    ["4,3 mil visualizaciones", 4_300],
    ["1,2 mil M de suscriptores", 1_200_000_000],
    ["2,5 M de suscriptores", 2_500_000],
    ["4,3 mil visualizações", 4_300],
    ["1,2 mi de visualizações", 1_200_000],
    ["2 bi", 2_000_000_000],
    ["12,3 тыс. подписчиков", 12_300],
    ["1,2 млн просмотров", 1_200_000],
    ["3 млрд", 3_000_000_000],
    ["1.2万 回視聴", 12_000],
    ["12万人", 120_000],
    ["3億 回", 300_000_000],
    ["1.2千 回視聴", 1_200],
    ["12,3 E megtekintés", 12_300],
    ["1,2 M feliratkozó", 1_200_000],
  ])("%s", (text, expected) => {
    expect(parseAbbreviatedCount(text)).toBe(expected);
  });

  test("returns null without digits", () => {
    expect(parseAbbreviatedCount("No views")).toBeNull();
  });
});

describe("parsePublishedTimeText per language", () => {
  test.each([
    ["Streamed 3 weeks ago", 3, "week"],
    ["hace 3 días", 3, "day"],
    ["Transmitido hace 1 año", 1, "year"],
    ["hace 2 meses", 2, "month"],
    ["há 5 horas", 5, "hour"],
    ["há 1 mês", 1, "month"],
    ["há 2 anos", 2, "year"],
    ["3 дня назад", 3, "day"],
    ["5 минут назад", 5, "minute"],
    ["2 года назад", 2, "year"],
    ["1 неделю назад", 1, "week"],
    ["3 日前", 3, "day"],
    ["1 か月前", 1, "month"],
    ["2 週間前", 2, "week"],
    ["5 時間前", 5, "hour"],
    ["10 分前", 10, "minute"],
    ["4 年前", 4, "year"],
    ["5 napja", 5, "day"],
    ["3 hete", 3, "week"],
    ["2 hónapja", 2, "month"],
    ["1 éve", 1, "year"],
    ["2 évvel ezelőtt", 2, "year"],
    ["4 órája", 4, "hour"],
    ["20 perce", 20, "minute"],
    ["il y a 2 semaines", 2, "week"],
    ["1y ago", 1, "year"], ["1d ago", 1, "day"], ["11h ago", 11, "hour"], ["4mo ago", 4, "month"],
    ["2w ago", 2, "week"], ["5min ago", 5, "minute"], ["5m ago", 5, "minute"], ["30s ago", 30, "second"],
    ["Streamed 2d ago", 2, "day"],
    ["1 mies. temu", 1, "month"], ["3 mies. temu", 3, "month"], ["1 rok temu", 1, "year"], ["2 dni temu", 2, "day"],
    ["il y a 1 a", 1, "year"], ["il y a 3 m.", 3, "month"], ["il y a 3 sem.", 3, "week"], ["il y a 5 min", 5, "minute"],
    ["Diffusé il y a 2 j", 2, "day"], ["il y a 4 h", 4, "hour"],
    ["hace 1 a", 1, "year"], ["Emitido hace 1 d", 1, "day"], ["hace 5 a", 5, "year"], ["hace 6 m", 6, "month"], ["hace 3 m", 3, "month"],
    ["hace 2 sem.", 2, "week"], ["hace 5 min", 5, "minute"],
    ["há 1 a", 1, "year"], ["há 3 m", 3, "month"], ["há 2 sem.", 2, "week"], ["Transmitido há 5 min", 5, "minute"],
    ["1 г. назад", 1, "year"], ["3 мес. назад", 3, "month"], ["2 нед. назад", 2, "week"], ["5 дн. назад", 5, "day"],
    ["11 ч назад", 11, "hour"], ["5 мин назад", 5, "minute"], ["Транслировалось 3 дня назад", 3, "day"],
    ["vor 1 Jahr", 1, "year"], ["vor 6 Monaten", 6, "month"], ["vor 2 Tagen", 2, "day"], ["Gestreamt vor 3 Std.", 3, "hour"],
    ["Streamelve 3 hónapja", 3, "month"],
    ["vor 2 Monaten", 2, "month"],
    ["5 dni temu", 5, "day"],
  ] as Array<[string, number, PublishedAgo["unit"]]>)("%s", (text, value, unit) => {
    expect(parsePublishedTimeText(text)).toEqual({ value, unit });
  });

  test("rejects non-dates and future wording", () => {
    expect(parsePublishedTimeText("3 nap múlva")).toBeNull();
    expect(parsePublishedTimeText("100 Percent Fed Up")).toBeNull();
    expect(parsePublishedTimeText("3 Napkin Tricks")).toBeNull();
    expect(parsePublishedTimeText("1,234 views")).toBeNull();
    expect(parsePublishedTimeText(undefined)).toBeNull();
  });
});

describe("mentionsDeletedVideo", () => {
  test.each([
    "Video unavailable", "Film niedostępny", "Video nicht verfügbar", "Vidéo non disponible",
    "Vídeo no disponible", "Vídeo indisponível", "Видео недоступно", "動画は利用できません", "A videó nem érhető el",
    "ERROR: Ten film jest niedostępny",
  ])("%s", (message) => {
    expect(mentionsDeletedVideo(message)).toBe(true);
  });
  test("ignores unrelated errors", () => {
    expect(mentionsDeletedVideo("Sign in to confirm your age")).toBe(false);
  });
});
