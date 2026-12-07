/** Where a started, unfinished scheduled video is listed on the main feed. */
export type ScheduledProgressPlacement = "scheduled" | "continue" | "both";

export function normalizeScheduledProgressPlacement(value: unknown): ScheduledProgressPlacement {
  return value === "continue" || value === "both" ? value : "scheduled";
}
