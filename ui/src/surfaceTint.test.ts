import { describe, expect, test } from "bun:test";
import { contrastRatio, readableSurfaceTint } from "./surfaceTint";

const hex = (value: string) => { const n = Number.parseInt(value.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, (n & 255)] as const; };
// Same model the clamp uses: the wash at its strongest point over the lightest card.
const paintedContrast = (color: string, strength: number, text: number) => {
  const [r, g, b] = hex(color);
  const a = strength / 100;
  return contrastRatio([text, text, text], [r * a + 49 * (1 - a), g * a + 49 * (1 - a), b * a + 49 * (1 - a)]);
};

describe("card tint readability", () => {
  test("keeps body text at 4.5:1 and secondary text at 3:1 or better for any colour at the strongest setting", () => {
    for (const color of ["#ffffff", "#ffff00", "#00ffff", "#ffd700", "#3ea6ff", "#ff0000", "#0a5fff", "#00ff00", "#ff69b4", "#000000"]) {
      const safe = readableSurfaceTint(color, 40);
      expect(paintedContrast(safe, 40, 241) >= 4.5).toBe(true);
      expect(paintedContrast(safe, 40, 170) >= 3).toBe(true);
    }
  });

  test("leaves a colour alone when it is already readable and only darkens the ones that are not", () => {
    expect(readableSurfaceTint("#0a5fff", 40)).toBe("#0a5fff");
    expect(readableSurfaceTint("#ffffff", 12)).toBe("#ffffff");
    const clamped = readableSurfaceTint("#ffffff", 40);
    expect(clamped === "#ffffff").toBe(false);
    expect(hex(clamped)[0] < 255).toBe(true);
  });
});
