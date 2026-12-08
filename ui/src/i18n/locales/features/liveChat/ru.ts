import type { liveChatEn } from "./en";

export const liveChatRu: Record<keyof typeof liveChatEn, string> = {
  liveChatLoading: "Загрузка чата…",
  liveChatEmpty: "Сообщений пока нет.",
  liveChatWaiting: "Чат откроется, когда начнётся трансляция.",
  liveChatUnavailable: "Чат недоступен для этой трансляции.",
  liveChatDisabled: "Чат отключён для этой трансляции.",
  liveChatEnded: "Чат завершён.",
  liveChatOwner: "Владелец канала",
  liveChatModerator: "Модератор",
  liveChatVerified: "Подтверждённый",
  liveChatMember: "Участник",
  liveChatHide: "Скрыть чат",
  liveChatShow: "Показать чат",
  liveChatReconnecting: "Переподключение к чату…",
};
