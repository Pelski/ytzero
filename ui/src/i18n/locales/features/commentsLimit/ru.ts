import type { commentsLimitEn } from "./en";

export const commentsLimitRu: Record<keyof typeof commentsLimitEn, string> = {
  watchCommentsLimit: "Сколько комментариев загружать",
  watchCommentsLimitHint: "Сколько комментариев вместе с ответами загружается при открытии комментариев. Если загрузилось ровно столько, кнопка «Загрузить ещё» получит больше.",
  commentsLoadMore: "Загрузить ещё",
  commentsLoadingMore: "Загрузка…",
};
