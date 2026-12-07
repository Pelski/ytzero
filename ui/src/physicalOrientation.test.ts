import { expect, test } from "bun:test";
import { physicalOrientation } from "./physicalOrientation";

test("recognizes both landscape directions independently of screen rotation lock", () => {
  expect(physicalOrientation(0, 90)).toBe("landscape");
  expect(physicalOrientation(0, -90)).toBe("landscape");
  expect(physicalOrientation(175, 85)).toBe("landscape");
  expect(physicalOrientation(90, 0)).toBe("portrait");
  expect(physicalOrientation(-90, 0)).toBe("portrait");
});

test("ignores flat, diagonal, missing and invalid sensor samples", () => {
  for (const [beta, gamma] of [[0, 0], [180, 0], [45, 45], [null, 90], [90, null], [NaN, 0], [0, Infinity]]) {
    expect(physicalOrientation(beta!, gamma!)).toBe(null);
  }
});
