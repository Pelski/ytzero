import type { tvPairingEn } from "./en";

export const tvPairingDe: Record<keyof typeof tvPairingEn, string> = {
  tvPairingTitle: "Fernseher verbinden",
  tvPairingDescription: "Gib den auf dem Fernseher angezeigten YT-Zero-Code ein und erlaube dann den Zugriff auf dieses Profil.",
  tvPairingConfirmDescription: "Prüfe Gerät und Profil und erlaube dann den Zugriff vom Fernseher.",
  tvPairingCodeLabel: "TV-Code",
  tvPairingCodeHint: "Der Code besteht aus acht Buchstaben oder Ziffern und läuft nach 10 Minuten ab.",
  tvPairingCheck: "Code prüfen",
  tvPairingChecking: "Wird geprüft…",
  tvPairingInvalid: "Dieser Code ist ungültig oder abgelaufen.",
  tvPairingApprovalFailed: "Der Zugriff konnte nicht bestätigt werden. Versuche es erneut.",
  tvPairingDevice: "Gerät",
  tvPairingProfile: "Profil",
  tvPairingApprove: "Diesen Fernseher zulassen",
  tvPairingApproving: "Wird bestätigt…",
  tvPairingAlreadyApproved: "Bestätigt",
  tvPairingApprovedTitle: "Fernseher verbunden",
  tvPairingApprovedDescription: "Du kannst zum Fernseher zurückkehren. Der Feed öffnet sich automatisch.",
  tvPairingSecurityTitle: "Vor dem Bestätigen",
  tvPairingSecurityDescription: "Bestätige nur einen Fernseher, den du erkennst. Er erhält 30 Tage lang Zugriff auf das oben angezeigte Profil.",
};
