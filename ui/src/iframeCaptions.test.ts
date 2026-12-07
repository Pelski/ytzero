import { expect, test } from "bun:test";
import type { WatchPlayerHandle } from "./playerHandle";
import { applyPendingIframeCaptions, setIframeCaptions, toggleIframeCaptions } from "./iframeCaptions";

test("caption toggle selects a regional track and disables without unloading its catalog", () => {
  let track = {};
  const french = { languageCode: "fr-FR" };
  const player = {
    getOption: (_module: string, option: string) => option === "tracklist" ? [{ languageCode: "en" }, french] : track,
    setOption: (_module: string, _option: string, value: object) => { track = value; },
    loadModule: () => {},
  } as unknown as WatchPlayerHandle;
  toggleIframeCaptions(player, "fr");
  expect(track).toBe(french);
  toggleIframeCaptions(player, "fr");
  expect(track).toEqual({});
});
test("an async caption module applies pending selection and a second toggle cancels it", () => {
  let ready = false;
  let track = {};
  const player = {
    getOption: (_module: string, option: string) => option === "tracklist" ? ready ? [{ languageCode: "pl" }] : [] : track,
    setOption: (_module: string, _option: string, value: object) => { track = value; }, loadModule: () => {},
  } as unknown as WatchPlayerHandle;
  expect(setIframeCaptions(player, true, "pl")).toBe(false);
  ready = true;
  expect(applyPendingIframeCaptions(player)).toBe(true);
  expect(track).toEqual({ languageCode: "pl" });
  setIframeCaptions(player, false, "pl");
  ready = false;
  toggleIframeCaptions(player, "pl");
  toggleIframeCaptions(player, "pl");
  ready = true;
  expect(applyPendingIframeCaptions(player)).toBe(null);
  expect(track).toEqual({});
});
