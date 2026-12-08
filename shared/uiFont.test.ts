import { describe, expect, test } from "bun:test";
import { parseUiFontSetting, UI_FONT_MAX_LENGTH } from "./uiFont";

describe("interface font setting", () => {
  test("accepts real family names, including non-Latin ones, and trims", () => {
    for (const name of ["Inter", "Source Sans 3", "SF Pro Display", "M PLUS 1p", "Noto Sans JP", "游ゴシック", "맑은 고딕", "Segoe UI Variable", "Courier New", "Fira Code-Retina", "Adobe Garamond Pro", "Bookerly_X", "Hiragino Kaku Gothic ProN", "O'Reilly Sans", "Baskerville & Co.", "Font+Plus", "Ãrial", "Гарнитура"]) {
      expect(parseUiFontSetting(name)).toBe(name);
    }
    expect(parseUiFontSetting("  Inter  ")).toBe("Inter");
    expect(parseUiFontSetting("")).toBe("");
    expect(parseUiFontSetting("   ")).toBe("");
  });

  test("rejects anything that could escape a font-family declaration", () => {
    for (const name of [
      'Arial"; background:url(x)', "Arial; color:red", "Arial}body{x:y", "a{b", "url(x)", "Arial<script>", "a\\b", "a/b", "a:b",
      'quote"d', "a`b", "a\nb", "a\tb", "a,b", "a\u2028b", "a\u00a0b", "@import", "a!b", "a%b", "a(b", 5, null, undefined, {}, ["Inter"],
    ]) {
      expect(parseUiFontSetting(name)).toBe(null);
    }
    expect(parseUiFontSetting("a".repeat(UI_FONT_MAX_LENGTH))).toBe("a".repeat(UI_FONT_MAX_LENGTH));
    expect(parseUiFontSetting("a".repeat(UI_FONT_MAX_LENGTH + 1))).toBe(null);
  });
});
