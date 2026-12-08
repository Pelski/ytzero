import type { localChannelsEn } from "./en";

export const localChannelsFr: Record<keyof typeof localChannelsEn, string> = {
  localChannelCreate: "Créer une chaîne locale",
  localChannelFolder: "Dossier du serveur",
  localChannelFolderHint: "Saisissez le chemin absolu d’un dossier sur le serveur YT Zero. Fichiers pris en charge : MP4, M4V et WebM. Les fichiers restent en place ; seul un administrateur peut configurer les dossiers.",
  localChannelName: "Nom de la chaîne (facultatif)",
  localChannelNameHint: "Le nom du dossier est utilisé par défaut.",
  localChannelCreateAction: "Créer et analyser",
  localChannelCreateError: "Impossible de créer la chaîne locale. Vérifiez le dossier du serveur, puis réessayez.",
  localChannelScan: "Analyser le dossier",
  localChannelScanSuccess: "Dossier analysé",
  localChannelScanError: "Impossible d’analyser le dossier. Vérifiez que le serveur peut toujours le lire.",
  localChannelEmpty: "Aucun fichier lisible trouvé. Ajoutez des fichiers MP4, M4V ou WebM au dossier, puis relancez l’analyse.",
  localChannelServerFolder: "Dossier sur le serveur : {folder}",
};
