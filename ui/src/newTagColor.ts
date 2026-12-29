import { useCallback, useState } from "react";
import type { Tag } from "./api";
import { COLOR_PRESETS } from "./components/ui/colorPresets";

/** The least used preset, earliest in the palette first: unused colors, then another round from the start. */
export function nextTagColor(tags: readonly Pick<Tag, "color">[]): string {
  const uses = new Map<string, number>(COLOR_PRESETS.map((color) => [color, 0]));
  for (const tag of tags) {
    const color = tag.color.toLowerCase();
    const count = uses.get(color);
    if (count !== undefined) uses.set(color, count + 1);
  }
  const fewest = Math.min(...uses.values());
  return COLOR_PRESETS.find((color) => uses.get(color) === fewest)!;
}

/** Color of a new-tag form: suggested from the existing tags until the user picks one. Reset after creating a tag. */
export function useNewTagColor(tags: readonly Pick<Tag, "color">[]) {
  const [picked, setPicked] = useState<string | null>(null);
  const reset = useCallback(() => setPicked(null), []);
  return { color: picked ?? nextTagColor(tags), setColor: setPicked as (color: string) => void, reset };
}
