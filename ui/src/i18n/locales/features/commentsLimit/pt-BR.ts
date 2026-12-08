import type { commentsLimitEn } from "./en";

export const commentsLimitPtBr: Record<keyof typeof commentsLimitEn, string> = {
  watchCommentsLimit: "Comentários a carregar",
  watchCommentsLimitHint: "Quantos comentários, incluindo respostas, são buscados ao abrir os comentários. Se todos forem encontrados, “Carregar mais” busca um lote maior.",
  commentsLoadMore: "Carregar mais",
  commentsLoadingMore: "Carregando…",
};
