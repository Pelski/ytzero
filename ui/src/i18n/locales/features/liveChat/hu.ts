import type { liveChatEn } from "./en";

export const liveChatHu: Record<keyof typeof liveChatEn, string> = {
  liveChatLoading: "Chat betöltése…",
  liveChatEmpty: "Még nincs üzenet.",
  liveChatWaiting: "A chat a közvetítés indulásakor nyílik meg.",
  liveChatUnavailable: "Ehhez a közvetítéshez nem érhető el chat.",
  liveChatDisabled: "A chat ki van kapcsolva ennél a közvetítésnél.",
  liveChatEnded: "A chat véget ért.",
  liveChatOwner: "Csatornatulajdonos",
  liveChatModerator: "Moderátor",
  liveChatVerified: "Hitelesített",
  liveChatMember: "Tag",
  liveChatHide: "Chat elrejtése",
  liveChatShow: "Chat megjelenítése",
  liveChatReconnecting: "Újracsatlakozás a chathez…",
};
