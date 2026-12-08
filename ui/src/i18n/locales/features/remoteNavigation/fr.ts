import type { remoteNavigationEn } from "./en";

export const remoteNavigationFr: Record<keyof typeof remoteNavigationEn, string> = {
  remoteNavigation: "Navigation à la télécommande",
  remoteNavigationHint: "Déplacez-vous avec les flèches ou W A S D, validez avec Entrée et revenez avec Échap ou Retour arrière, comme avec une télécommande de télévision. Désactivée par défaut et enregistrée uniquement sur cet appareil. Atteindre un champ de texte ne fait que le sélectionner : appuyez sur Entrée pour commencer la saisie, chaque touche fonctionne alors comme d'habitude et Échap termine la saisie. Lorsqu'une vidéo est ouverte, les touches attribuées à un raccourci du lecteur (S enregistre une capture par défaut) conservent leur raccourci ; lecteur sélectionné, gauche/droite avancent ou reculent et Entrée lance ou met en pause. X ou Maj+Entrée ouvre les actions d'une vidéo.",
};
