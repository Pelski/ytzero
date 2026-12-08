import type { commentsLimitEn } from "./en";

export const commentsLimitHu: Record<keyof typeof commentsLimitEn, string> = {
  watchCommentsLimit: "Betöltendő hozzászólások",
  watchCommentsLimitHint: "Hány hozzászólás – válaszokkal együtt – töltődik be a hozzászólások megnyitásakor. Ha ennyi meg is van, a „Továbbiak betöltése” nagyobb adagot kér le.",
  commentsLoadMore: "Továbbiak betöltése",
  commentsLoadingMore: "Betöltés…",
};
