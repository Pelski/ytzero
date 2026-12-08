import type { tvPairingEn } from "./en";

export const tvPairingPl: Record<keyof typeof tvPairingEn, string> = {
  tvPairingTitle: "Połącz telewizor",
  tvPairingDescription: "Wpisz kod wyświetlony przez YT Zero na telewizorze, a następnie zatwierdź dostęp do tego profilu.",
  tvPairingConfirmDescription: "Sprawdź urządzenie i profil, a następnie zezwól na dostęp z telewizora.",
  tvPairingCodeLabel: "Kod z telewizora",
  tvPairingCodeHint: "Kod zawiera osiem liter lub cyfr i wygasa po 10 minutach.",
  tvPairingCheck: "Sprawdź kod",
  tvPairingChecking: "Sprawdzanie…",
  tvPairingInvalid: "Ten kod jest nieprawidłowy albo wygasł.",
  tvPairingApprovalFailed: "Nie udało się zatwierdzić dostępu. Spróbuj ponownie.",
  tvPairingDevice: "Urządzenie",
  tvPairingProfile: "Profil",
  tvPairingApprove: "Zezwól temu telewizorowi",
  tvPairingApproving: "Zatwierdzanie…",
  tvPairingAlreadyApproved: "Zatwierdzono",
  tvPairingApprovedTitle: "Telewizor połączony",
  tvPairingApprovedDescription: "Możesz wrócić do telewizora. Feed otworzy się automatycznie.",
  tvPairingSecurityTitle: "Zanim zatwierdzisz",
  tvPairingSecurityDescription: "Zatwierdź tylko telewizor, który rozpoznajesz. Otrzyma dostęp do wskazanego wyżej profilu na 30 dni.",
};
