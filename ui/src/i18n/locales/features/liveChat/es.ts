import type { liveChatEn } from "./en";

export const liveChatEs: Record<keyof typeof liveChatEn, string> = {
  liveChatLoading: "Cargando el chat…",
  liveChatEmpty: "Aún no hay mensajes.",
  liveChatWaiting: "El chat se abrirá cuando empiece la emisión.",
  liveChatUnavailable: "El chat no está disponible para esta emisión.",
  liveChatDisabled: "El chat está desactivado en esta emisión.",
  liveChatEnded: "El chat ha terminado.",
  liveChatOwner: "Propietario del canal",
  liveChatModerator: "Moderador",
  liveChatVerified: "Verificado",
  liveChatMember: "Miembro",
  liveChatHide: "Ocultar el chat",
  liveChatShow: "Mostrar el chat",
  liveChatReconnecting: "Reconectando con el chat…",
};
