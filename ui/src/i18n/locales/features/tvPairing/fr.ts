import type { tvPairingEn } from "./en";

export const tvPairingFr: Record<keyof typeof tvPairingEn, string> = {
  tvPairingTitle: "Associer un téléviseur",
  tvPairingDescription: "Saisissez le code YT Zero affiché sur le téléviseur, puis autorisez l’accès à ce profil.",
  tvPairingConfirmDescription: "Vérifiez l’appareil et le profil, puis autorisez l’accès depuis le téléviseur.",
  tvPairingCodeLabel: "Code du téléviseur",
  tvPairingCodeHint: "Le code contient huit lettres ou chiffres et expire après 10 minutes.",
  tvPairingCheck: "Vérifier le code",
  tvPairingChecking: "Vérification…",
  tvPairingInvalid: "Ce code est incorrect ou a expiré.",
  tvPairingApprovalFailed: "Impossible d’autoriser l’accès. Réessayez.",
  tvPairingDevice: "Appareil",
  tvPairingProfile: "Profil",
  tvPairingApprove: "Autoriser ce téléviseur",
  tvPairingApproving: "Autorisation…",
  tvPairingAlreadyApproved: "Autorisé",
  tvPairingApprovedTitle: "Téléviseur associé",
  tvPairingApprovedDescription: "Vous pouvez retourner au téléviseur. Le fil s’ouvrira automatiquement.",
  tvPairingSecurityTitle: "Avant d’autoriser",
  tvPairingSecurityDescription: "N’autorisez qu’un téléviseur que vous reconnaissez. Il accédera au profil ci-dessus pendant 30 jours.",
};
