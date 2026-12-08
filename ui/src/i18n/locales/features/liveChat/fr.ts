import type { liveChatEn } from "./en";

export const liveChatFr: Record<keyof typeof liveChatEn, string> = {
  liveChatLoading: "Chargement du chat…",
  liveChatEmpty: "Aucun message pour l’instant.",
  liveChatWaiting: "Le chat s’ouvrira au début du direct.",
  liveChatUnavailable: "Le chat n’est pas disponible pour ce direct.",
  liveChatDisabled: "Le chat est désactivé pour ce direct.",
  liveChatEnded: "Le chat est terminé.",
  liveChatOwner: "Propriétaire de la chaîne",
  liveChatModerator: "Modérateur",
  liveChatVerified: "Vérifié",
  liveChatMember: "Membre",
  liveChatHide: "Masquer le chat",
  liveChatShow: "Afficher le chat",
  liveChatReconnecting: "Reconnexion au chat…",
};
