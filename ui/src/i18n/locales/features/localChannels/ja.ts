import type { localChannelsEn } from "./en";

export const localChannelsJa: Record<keyof typeof localChannelsEn, string> = {
  localChannelCreate: "ローカルチャンネルを作成",
  localChannelFolder: "サーバー上のフォルダー",
  localChannelFolderHint: "YT Zero サーバー上のフォルダーの絶対パスを入力してください。対応ファイル: MP4、M4V、WebM。ファイルは移動されません。フォルダーを設定できるのは管理者だけです。",
  localChannelName: "チャンネル名（任意）",
  localChannelNameHint: "既定ではフォルダー名を使用します。",
  localChannelCreateAction: "作成してスキャン",
  localChannelCreateError: "ローカルチャンネルを作成できませんでした。サーバー上のフォルダーを確認して再試行してください。",
  localChannelScan: "フォルダーをスキャン",
  localChannelScanSuccess: "フォルダーをスキャンしました",
  localChannelScanError: "フォルダーをスキャンできませんでした。サーバーから引き続き読み取れるか確認してください。",
  localChannelEmpty: "再生できるファイルがありません。フォルダーに MP4、M4V、WebM ファイルを追加して再スキャンしてください。",
  localChannelServerFolder: "サーバー上のフォルダー: {folder}",
};
