import type { localChannelsEn } from "./en";

export const localChannelsPl: Record<keyof typeof localChannelsEn, string> = {
  localChannelCreate: "Utwórz kanał lokalny",
  localChannelFolder: "Folder na serwerze",
  localChannelFolderHint: "Podaj bezwzględną ścieżkę folderu na serwerze YT Zero. Obsługiwane pliki: MP4, M4V i WebM. Pliki pozostają na miejscu; foldery może konfigurować tylko administrator.",
  localChannelName: "Nazwa kanału (opcjonalnie)",
  localChannelNameHint: "Domyślnie używana jest nazwa folderu.",
  localChannelCreateAction: "Utwórz i przeskanuj",
  localChannelCreateError: "Nie udało się utworzyć kanału lokalnego. Sprawdź folder na serwerze i spróbuj ponownie.",
  localChannelScan: "Przeskanuj folder",
  localChannelScanSuccess: "Folder przeskanowany",
  localChannelScanError: "Nie udało się przeskanować folderu. Sprawdź, czy serwer nadal ma do niego dostęp.",
  localChannelEmpty: "Nie znaleziono plików do odtworzenia. Dodaj pliki MP4, M4V lub WebM do folderu i przeskanuj go ponownie.",
  localChannelServerFolder: "Folder na serwerze: {folder}",
};
