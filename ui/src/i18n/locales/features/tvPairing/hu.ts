import type { tvPairingEn } from "./en";

export const tvPairingHu: Record<keyof typeof tvPairingEn, string> = {
  tvPairingTitle: "Televízió párosítása",
  tvPairingDescription: "Írd be a televízión megjelenő YT Zero-kódot, majd engedélyezd a hozzáférést ehhez a profilhoz.",
  tvPairingConfirmDescription: "Ellenőrizd az eszközt és a profilt, majd engedélyezd a hozzáférést a televízióról.",
  tvPairingCodeLabel: "TV-kód",
  tvPairingCodeHint: "A kód nyolc betűből vagy számból áll, és 10 perc múlva lejár.",
  tvPairingCheck: "Kód ellenőrzése",
  tvPairingChecking: "Ellenőrzés…",
  tvPairingInvalid: "Ez a kód érvénytelen vagy lejárt.",
  tvPairingApprovalFailed: "Nem sikerült engedélyezni a hozzáférést. Próbáld újra.",
  tvPairingDevice: "Eszköz",
  tvPairingProfile: "Profil",
  tvPairingApprove: "Televízió engedélyezése",
  tvPairingApproving: "Engedélyezés…",
  tvPairingAlreadyApproved: "Engedélyezve",
  tvPairingApprovedTitle: "Televízió párosítva",
  tvPairingApprovedDescription: "Visszatérhetsz a televízióhoz. A hírfolyam automatikusan megnyílik.",
  tvPairingSecurityTitle: "Engedélyezés előtt",
  tvPairingSecurityDescription: "Csak olyan televíziót engedélyezz, amelyet felismersz. 30 napig hozzáfér a fenti profilhoz.",
};
