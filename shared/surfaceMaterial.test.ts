import { describe, expect, test } from "bun:test";
import { isSurfaceMaterial, normalizeSurfaceMaterial, SURFACE_MATERIALS } from "./surfaceMaterial";

describe("surface material setting", () => {
  test("accepts exactly the default and the nine named materials", () => {
    expect([...SURFACE_MATERIALS]).toEqual(["default", "crystal", "frost", "dew", "silk", "smoke", "ember", "nacre", "onyx", "brushed"]);
    for (const id of SURFACE_MATERIALS) expect(isSurfaceMaterial(id)).toBe(true);
  });

  test("rejects anything that is not an exact id, including values that could reach a CSS selector", () => {
    for (const value of ["", "Crystal", " crystal", "crystal ", "clear", "glass", 'x"]{}', "constructor", "__proto__", 0, null, undefined, {}, ["frost"]]) {
      expect(isSurfaceMaterial(value)).toBe(false);
    }
  });

  test("normalizes unknown stored values to the default", () => {
    expect(normalizeSurfaceMaterial("onyx")).toBe("onyx");
    expect(normalizeSurfaceMaterial("aluminium")).toBe("default");
    expect(normalizeSurfaceMaterial(undefined)).toBe("default");
    expect(normalizeSurfaceMaterial(3)).toBe("default");
  });
});
