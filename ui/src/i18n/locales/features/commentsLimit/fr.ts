import type { commentsLimitEn } from "./en";

export const commentsLimitFr: Record<keyof typeof commentsLimitEn, string> = {
  watchCommentsLimit: "Commentaires à charger",
  watchCommentsLimitHint: "Nombre de commentaires, réponses comprises, récupérés à l'ouverture des commentaires. S'ils sont tous trouvés, « Charger plus » en récupère un lot plus grand.",
  commentsLoadMore: "Charger plus",
  commentsLoadingMore: "Chargement…",
};
