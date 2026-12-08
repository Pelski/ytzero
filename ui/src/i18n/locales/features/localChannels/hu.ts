import type { localChannelsEn } from "./en";

export const localChannelsHu: Record<keyof typeof localChannelsEn, string> = {
  localChannelCreate: "Helyi csatorna létrehozása",
  localChannelFolder: "Szervermappa",
  localChannelFolderHint: "Add meg a YT Zero szerveren lévő mappa abszolút elérési útját. Támogatott fájlok: MP4, M4V és WebM. A fájlok a helyükön maradnak; mappát csak a rendszergazda állíthat be.",
  localChannelName: "Csatornanév (nem kötelező)",
  localChannelNameHint: "Alapértelmezés szerint a mappa neve lesz.",
  localChannelCreateAction: "Létrehozás és beolvasás",
  localChannelCreateError: "Nem sikerült létrehozni a helyi csatornát. Ellenőrizd a szervermappát, majd próbáld újra.",
  localChannelScan: "Mappa beolvasása",
  localChannelScanSuccess: "Mappa beolvasva",
  localChannelScanError: "Nem sikerült beolvasni a mappát. Ellenőrizd, hogy a szerver továbbra is tudja-e olvasni.",
  localChannelEmpty: "Nem található lejátszható fájl. Adj hozzá MP4-, M4V- vagy WebM-fájlokat a mappához, majd olvasd be újra.",
  localChannelServerFolder: "Mappa a szerveren: {folder}",
};
