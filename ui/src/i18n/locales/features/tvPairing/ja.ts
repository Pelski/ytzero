import type { tvPairingEn } from "./en";

export const tvPairingJa: Record<keyof typeof tvPairingEn, string> = {
  tvPairingTitle: "テレビを接続",
  tvPairingDescription: "テレビに表示された YT Zero のコードを入力し、このプロフィールへのアクセスを許可します。",
  tvPairingConfirmDescription: "デバイスとプロフィールを確認し、テレビからのアクセスを許可してください。",
  tvPairingCodeLabel: "テレビのコード",
  tvPairingCodeHint: "コードは8文字の英数字で、10分後に期限切れになります。",
  tvPairingCheck: "コードを確認",
  tvPairingChecking: "確認中…",
  tvPairingInvalid: "コードが無効か、期限切れです。",
  tvPairingApprovalFailed: "アクセスを許可できませんでした。もう一度お試しください。",
  tvPairingDevice: "デバイス",
  tvPairingProfile: "プロフィール",
  tvPairingApprove: "このテレビを許可",
  tvPairingApproving: "許可中…",
  tvPairingAlreadyApproved: "許可済み",
  tvPairingApprovedTitle: "テレビを接続しました",
  tvPairingApprovedDescription: "テレビに戻ってください。フィードが自動的に開きます。",
  tvPairingSecurityTitle: "許可する前に",
  tvPairingSecurityDescription: "心当たりのあるテレビだけを許可してください。上記のプロフィールに30日間アクセスできます。",
};
