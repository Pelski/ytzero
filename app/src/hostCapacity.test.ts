import { expect, test } from "bun:test";
import { isLowPowerHost, usableCpus } from "./hostCapacity";

test("a container CPU limit counts, not the host's visible cores", () => {
  expect(usableCpus("200000 100000", 8)).toBe(2);
  expect(usableCpus("150000 100000", 8)).toBe(2);
  expect(usableCpus("max 100000", 8)).toBe(8);
  expect(usableCpus(null, 4)).toBe(4);
  expect(usableCpus("800000 100000", 4)).toBe(4);
});

test("two cores, or an ARM board with up to four, is a low-power host", () => {
  expect(isLowPowerHost(2, "x64")).toBe(true);
  expect(isLowPowerHost(4, "arm64")).toBe(true);
  expect(isLowPowerHost(4, "x64")).toBe(false);
  expect(isLowPowerHost(8, "arm64")).toBe(false);
});
