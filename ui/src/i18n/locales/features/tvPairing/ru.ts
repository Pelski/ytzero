import type { tvPairingEn } from "./en";

export const tvPairingRu: Record<keyof typeof tvPairingEn, string> = {
  tvPairingTitle: "Подключить телевизор",
  tvPairingDescription: "Введите код YT Zero с экрана телевизора и разрешите доступ к этому профилю.",
  tvPairingConfirmDescription: "Проверьте устройство и профиль, затем разрешите доступ с телевизора.",
  tvPairingCodeLabel: "Код телевизора",
  tvPairingCodeHint: "Код состоит из восьми букв или цифр и действует 10 минут.",
  tvPairingCheck: "Проверить код",
  tvPairingChecking: "Проверка…",
  tvPairingInvalid: "Этот код недействителен или срок его действия истёк.",
  tvPairingApprovalFailed: "Не удалось разрешить доступ. Попробуйте ещё раз.",
  tvPairingDevice: "Устройство",
  tvPairingProfile: "Профиль",
  tvPairingApprove: "Разрешить этому телевизору",
  tvPairingApproving: "Подтверждение…",
  tvPairingAlreadyApproved: "Разрешено",
  tvPairingApprovedTitle: "Телевизор подключён",
  tvPairingApprovedDescription: "Можно вернуться к телевизору. Лента откроется автоматически.",
  tvPairingSecurityTitle: "Перед подтверждением",
  tvPairingSecurityDescription: "Разрешайте доступ только знакомому телевизору. Он получит доступ к указанному профилю на 30 дней.",
};
