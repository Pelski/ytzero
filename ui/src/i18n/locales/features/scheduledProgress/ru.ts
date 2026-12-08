import type { scheduledProgressEn } from "./en";

export const scheduledProgressRu: Record<keyof typeof scheduledProgressEn, string> = {
  scheduledProgressPlacement: "Начатые запланированные видео",
  scheduledProgressPlacementHint: "Где на главной ленте показывается запланированное видео, которое вы начали, но не досмотрели.",
  scheduledProgressScheduled: "Только в «Запланировано»",
  scheduledProgressContinue: "Только в «Продолжайте смотреть»",
  scheduledProgressBoth: "В обоих разделах",
};
