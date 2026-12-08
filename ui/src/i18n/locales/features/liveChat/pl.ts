import type { liveChatEn } from "./en";

export const liveChatPl: Record<keyof typeof liveChatEn, string> = {
  liveChatLoading: "Wczytywanie czatu…",
  liveChatEmpty: "Brak wiadomości.",
  liveChatWaiting: "Czat otworzy się wraz z początkiem transmisji.",
  liveChatUnavailable: "Czat nie jest dostępny dla tej transmisji.",
  liveChatDisabled: "Czat jest wyłączony dla tej transmisji.",
  liveChatEnded: "Czat się zakończył.",
  liveChatOwner: "Właściciel kanału",
  liveChatModerator: "Moderator",
  liveChatVerified: "Zweryfikowany",
  liveChatMember: "Członek",
  liveChatHide: "Ukryj czat",
  liveChatShow: "Pokaż czat",
  liveChatReconnecting: "Ponowne łączenie z czatem…",
};
