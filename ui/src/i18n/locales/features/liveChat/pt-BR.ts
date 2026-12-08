import type { liveChatEn } from "./en";

export const liveChatPtBr: Record<keyof typeof liveChatEn, string> = {
  liveChatLoading: "Carregando o chat…",
  liveChatEmpty: "Ainda não há mensagens.",
  liveChatWaiting: "O chat abre quando a transmissão começa.",
  liveChatUnavailable: "O chat não está disponível para esta transmissão.",
  liveChatDisabled: "O chat está desativado nesta transmissão.",
  liveChatEnded: "O chat foi encerrado.",
  liveChatOwner: "Proprietário do canal",
  liveChatModerator: "Moderador",
  liveChatVerified: "Verificado",
  liveChatMember: "Membro",
  liveChatHide: "Ocultar o chat",
  liveChatShow: "Mostrar o chat",
  liveChatReconnecting: "Reconectando ao chat…",
};
