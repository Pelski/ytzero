import type { liveChatEn } from "./en";

export const liveChatJa: Record<keyof typeof liveChatEn, string> = {
  liveChatLoading: "チャットを読み込み中…",
  liveChatEmpty: "まだメッセージはありません。",
  liveChatWaiting: "配信が始まるとチャットが開きます。",
  liveChatUnavailable: "この配信ではチャットを利用できません。",
  liveChatDisabled: "この配信ではチャットがオフになっています。",
  liveChatEnded: "チャットは終了しました。",
  liveChatOwner: "チャンネルオーナー",
  liveChatModerator: "モデレーター",
  liveChatVerified: "認証済み",
  liveChatMember: "メンバー",
  liveChatHide: "チャットを非表示",
  liveChatShow: "チャットを表示",
  liveChatReconnecting: "チャットに再接続しています…",
};
