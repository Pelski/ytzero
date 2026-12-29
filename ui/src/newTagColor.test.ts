import { describe, expect, test } from "bun:test";
import { COLOR_PRESETS } from "./components/ui/colorPresets";
import { nextTagColor } from "./newTagColor";

const tags = (...colors: string[]) => colors.map((color) => ({ color }));

describe("new tag color", () => {
  test("suggests the first preset no tag uses, ignoring case and custom colors", () => {
    expect(nextTagColor([])).toBe(COLOR_PRESETS[0]);
    expect(nextTagColor(tags(COLOR_PRESETS[0].toUpperCase(), "#123456", COLOR_PRESETS[2]))).toBe(COLOR_PRESETS[1]);
  });

  test("starts another round once every preset is used", () => {
    expect(nextTagColor(tags(...COLOR_PRESETS))).toBe(COLOR_PRESETS[0]);
    expect(nextTagColor(tags(...COLOR_PRESETS, COLOR_PRESETS[0]))).toBe(COLOR_PRESETS[1]);
  });
});
