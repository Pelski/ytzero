import type { commentsLimitEn } from "./en";

export const commentsLimitJa: Record<keyof typeof commentsLimitEn, string> = {
  watchCommentsLimit: "読み込むコメント数",
  watchCommentsLimitHint: "コメントを開いたときに取得するコメント数（返信を含む）です。その数だけ見つかった場合は「さらに読み込む」でより多く取得できます。",
  commentsLoadMore: "さらに読み込む",
  commentsLoadingMore: "読み込み中…",
};
