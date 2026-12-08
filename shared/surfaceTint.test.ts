import { describe, expect, test } from "bun:test";
import { normalizeSurfaceTint, normalizeSurfaceTintStrength, parseSurfaceTint, parseSurfaceTintStrength } from "./surfaceTint";

describe("surface tint setting", () => {
  test("accepts off or a six-digit hex colour and stores it lowercase", () => {
    expect(parseSurfaceTint("")).toBe("");
    expect(parseSurfaceTint("#3ea6ff")).toBe("#3ea6ff");
    expect(parseSurfaceTint("#3EA6FF")).toBe("#3ea6ff");
  });

  test("rejects anything that is not exactly #rrggbb, including CSS that could escape a declaration", () => {
    for (const value of ["#fff", "#12345", "#1234567", "3ea6ff", " #3ea6ff", "#3ea6ff ", "#gggggg", "red", "rgb(0,0,0)", "#3ea6ff;x:y", "#3ea6ff}", "url(x)", "#3ea6ffff", 0x3ea6ff, null, undefined, {}, ["#3ea6ff"]]) {
      expect(parseSurfaceTint(value)).toBe(null);
    }
  });

  test("strength is an integer from 2 to 40", () => {
    for (const value of [2, 12, 40, "2", "12", "40"]) expect(parseSurfaceTintStrength(value)).toBe(String(value));
    for (const value of [1, 41, 0, -5, 12.5, "12.5", "012", "1e1", "+12", "1", "41", "", " 12", "abc", NaN, Infinity, null, undefined, [12], {}]) {
      expect(parseSurfaceTintStrength(value)).toBe(null);
    }
  });

  test("restore normalizes: bad colours become off, unreadable strengths the default, out-of-range ones are clamped", () => {
    expect(normalizeSurfaceTint("#ABCDEF")).toBe("#abcdef");
    expect(normalizeSurfaceTint("blue")).toBe("");
    expect(normalizeSurfaceTint(5)).toBe("");
    expect(normalizeSurfaceTintStrength("25")).toBe(25);
    expect(normalizeSurfaceTintStrength("90")).toBe(40);
    expect(normalizeSurfaceTintStrength("0")).toBe(2);
    expect(normalizeSurfaceTintStrength("12.5")).toBe(12);
    expect(normalizeSurfaceTintStrength("abc")).toBe(12);
    expect(normalizeSurfaceTintStrength(undefined)).toBe(12);
  });
});
