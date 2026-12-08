import type { tvPairingEn } from "./en";

export const tvPairingEs: Record<keyof typeof tvPairingEn, string> = {
  tvPairingTitle: "Vincular un televisor",
  tvPairingDescription: "Introduce el código de YT Zero que aparece en el televisor y autoriza el acceso a este perfil.",
  tvPairingConfirmDescription: "Comprueba el dispositivo y el perfil y autoriza el acceso desde el televisor.",
  tvPairingCodeLabel: "Código del televisor",
  tvPairingCodeHint: "El código contiene ocho letras o números y caduca a los 10 minutos.",
  tvPairingCheck: "Comprobar código",
  tvPairingChecking: "Comprobando…",
  tvPairingInvalid: "Este código no es válido o ha caducado.",
  tvPairingApprovalFailed: "No se pudo autorizar el acceso. Inténtalo de nuevo.",
  tvPairingDevice: "Dispositivo",
  tvPairingProfile: "Perfil",
  tvPairingApprove: "Permitir este televisor",
  tvPairingApproving: "Autorizando…",
  tvPairingAlreadyApproved: "Autorizado",
  tvPairingApprovedTitle: "Televisor vinculado",
  tvPairingApprovedDescription: "Ya puedes volver al televisor. El feed se abrirá automáticamente.",
  tvPairingSecurityTitle: "Antes de autorizar",
  tvPairingSecurityDescription: "Autoriza solo un televisor que reconozcas. Tendrá acceso al perfil indicado durante 30 días.",
};
