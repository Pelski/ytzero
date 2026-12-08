import type { commentsLimitEn } from "./en";

export const commentsLimitPl: Record<keyof typeof commentsLimitEn, string> = {
  watchCommentsLimit: "Liczba wczytywanych komentarzy",
  watchCommentsLimitHint: "Ile komentarzy, razem z odpowiedziami, pobiera się przy otwarciu komentarzy. Jeśli wczyta się pełna liczba, przycisk Wczytaj więcej pobierze większą porcję.",
  commentsLoadMore: "Wczytaj więcej",
  commentsLoadingMore: "Wczytywanie…",
};
