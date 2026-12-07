import { describe, expect, test } from "bun:test";
import { parseRemoteNavigationEnabled } from "./remoteNavigationMode";

describe("remote navigation preference", () => {
  test("is off unless explicitly switched on", () => {
    expect(parseRemoteNavigationEnabled(null)).toBe(false);
    expect(parseRemoteNavigationEnabled(undefined)).toBe(false);
    expect(parseRemoteNavigationEnabled("")).toBe(false);
    expect(parseRemoteNavigationEnabled("auto")).toBe(false);
    expect(parseRemoteNavigationEnabled("on")).toBe(false);
    expect(parseRemoteNavigationEnabled("1")).toBe(true);
  });
});
