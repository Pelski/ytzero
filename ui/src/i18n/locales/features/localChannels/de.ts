import type { localChannelsEn } from "./en";

export const localChannelsDe: Record<keyof typeof localChannelsEn, string> = {
  localChannelCreate: "Lokalen Kanal erstellen",
  localChannelFolder: "Serverordner",
  localChannelFolderHint: "Gib einen absoluten Ordnerpfad auf dem YT-Zero-Server ein. Unterstützte Dateien: MP4, M4V und WebM. Dateien bleiben am Speicherort; nur Administratoren können Ordner konfigurieren.",
  localChannelName: "Kanalname (optional)",
  localChannelNameHint: "Standardmäßig wird der Ordnername verwendet.",
  localChannelCreateAction: "Erstellen und scannen",
  localChannelCreateError: "Der lokale Kanal konnte nicht erstellt werden. Prüfe den Serverordner und versuche es erneut.",
  localChannelScan: "Ordner scannen",
  localChannelScanSuccess: "Ordner gescannt",
  localChannelScanError: "Der Ordner konnte nicht gescannt werden. Prüfe, ob der Server ihn weiterhin lesen kann.",
  localChannelEmpty: "Keine abspielbaren Dateien gefunden. Füge MP4-, M4V- oder WebM-Dateien hinzu und scanne erneut.",
  localChannelServerFolder: "Ordner auf dem Server: {folder}",
};
