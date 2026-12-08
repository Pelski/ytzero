import type { commentsLimitEn } from "./en";

export const commentsLimitDe: Record<keyof typeof commentsLimitEn, string> = {
  watchCommentsLimit: "Zu ladende Kommentare",
  watchCommentsLimitHint: "Wie viele Kommentare samt Antworten beim Öffnen der Kommentare abgerufen werden. Werden so viele gefunden, lädt „Mehr laden“ eine größere Menge.",
  commentsLoadMore: "Mehr laden",
  commentsLoadingMore: "Wird geladen…",
};
