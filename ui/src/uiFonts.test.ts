import { describe, expect, test } from "bun:test";
import { buildFontFamilyList, DEFAULT_UI_FONT_STACK, mergeFontFamilies, uiFontStack } from "./uiFonts";

describe("interface font list", () => {
  test("merges sources without case-insensitive duplicates and drops unsafe names", () => {
    expect(mergeFontFamilies(["Inter", "Menlo"], ["inter", "Avenir Next", 'Bad"; x:y', "Noto Sans (Beta)", "游ゴシック", "  Futura "]))
      .toEqual(["Avenir Next", "Futura", "Inter", "Menlo", "游ゴシック"]);
  });

  test("always lists the saved font even when it was not detected", () => {
    expect(buildFontFamilyList(["Inter"], [], "My Custom Font")).toEqual(["Inter", "My Custom Font"]);
    expect(buildFontFamilyList(["Inter"], ["inter"], "Inter")).toEqual(["Inter"]);
  });

  test("keeps generic family keywords out of the installed-font list", () => {
    expect(buildFontFamilyList(["Inter"], [], "system-ui")).toEqual(["Inter"]);
  });

  test("falls back to the default stack behind the chosen font", () => {
    expect(uiFontStack("")).toBe(DEFAULT_UI_FONT_STACK);
    expect(uiFontStack("Inter")).toBe(`"Inter", ${DEFAULT_UI_FONT_STACK}`);
    expect(uiFontStack("O'Reilly Sans")).toBe(`"O'Reilly Sans", ${DEFAULT_UI_FONT_STACK}`);
    expect(uiFontStack("ui-monospace").startsWith("ui-monospace,")).toBe(true);
  });
});
