import type { scheduledProgressEn } from "./en";

export const scheduledProgressJa: Record<keyof typeof scheduledProgressEn, string> = {
  scheduledProgressPlacement: "再生を始めた予定済み動画",
  scheduledProgressPlacementHint: "再生を始めたものの見終わっていない予定済み動画を、メインフィードのどこに表示するかを選びます。",
  scheduledProgressScheduled: "スケジュールのみ",
  scheduledProgressContinue: "続きを見るのみ",
  scheduledProgressBoth: "両方",
};
