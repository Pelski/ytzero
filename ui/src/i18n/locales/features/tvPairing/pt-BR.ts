import type { tvPairingEn } from "./en";

export const tvPairingPtBr: Record<keyof typeof tvPairingEn, string> = {
  tvPairingTitle: "Conectar uma TV",
  tvPairingDescription: "Digite o código do YT Zero exibido na televisão e autorize o acesso a este perfil.",
  tvPairingConfirmDescription: "Confira o dispositivo e o perfil e autorize o acesso pela televisão.",
  tvPairingCodeLabel: "Código da TV",
  tvPairingCodeHint: "O código contém oito letras ou números e expira após 10 minutos.",
  tvPairingCheck: "Verificar código",
  tvPairingChecking: "Verificando…",
  tvPairingInvalid: "Este código é inválido ou expirou.",
  tvPairingApprovalFailed: "Não foi possível autorizar o acesso. Tente novamente.",
  tvPairingDevice: "Dispositivo",
  tvPairingProfile: "Perfil",
  tvPairingApprove: "Permitir esta TV",
  tvPairingApproving: "Autorizando…",
  tvPairingAlreadyApproved: "Autorizado",
  tvPairingApprovedTitle: "TV conectada",
  tvPairingApprovedDescription: "Você pode voltar para a televisão. O feed abrirá automaticamente.",
  tvPairingSecurityTitle: "Antes de autorizar",
  tvPairingSecurityDescription: "Autorize apenas uma televisão que você reconheça. Ela terá acesso ao perfil acima por 30 dias.",
};
