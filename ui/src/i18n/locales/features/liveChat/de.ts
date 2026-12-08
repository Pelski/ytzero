import type { liveChatEn } from "./en";

export const liveChatDe: Record<keyof typeof liveChatEn, string> = {
  liveChatLoading: "Chat wird geladen …",
  liveChatEmpty: "Noch keine Nachrichten.",
  liveChatWaiting: "Der Chat öffnet sich, sobald der Stream startet.",
  liveChatUnavailable: "Für diesen Stream ist kein Chat verfügbar.",
  liveChatDisabled: "Der Chat ist für diesen Stream deaktiviert.",
  liveChatEnded: "Der Chat ist beendet.",
  liveChatOwner: "Kanalinhaber",
  liveChatModerator: "Moderator",
  liveChatVerified: "Verifiziert",
  liveChatMember: "Mitglied",
  liveChatHide: "Chat ausblenden",
  liveChatShow: "Chat einblenden",
  liveChatReconnecting: "Verbindung zum Chat wird wiederhergestellt …",
};
