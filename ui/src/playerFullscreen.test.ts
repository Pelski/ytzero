import { expect, test } from "bun:test";
import { enterPlayerFullscreen, togglePlayerFullscreen } from "./playerFullscreen";

function player(fullscreenEnabled: boolean, standard?: () => Promise<void>) {
  let entered = 0;
  let exited = 0;
  const video = {
    webkitDisplayingFullscreen: false,
    webkitEnterFullscreen: () => { entered++; video.webkitDisplayingFullscreen = true; },
    webkitExitFullscreen: () => { exited++; video.webkitDisplayingFullscreen = false; },
  };
  const root = {
    ownerDocument: { fullscreenEnabled, fullscreenElement: null },
    requestFullscreen: standard,
    querySelector: () => video,
  } as unknown as HTMLElement;
  return { root, counts: () => [entered, exited] };
}

test("iPhone uses native video fullscreen synchronously even when element API exists but is disabled", () => {
  let standardCalls = 0;
  const { root, counts } = player(false, async () => { standardCalls++; });
  togglePlayerFullscreen(root);
  expect(counts()).toEqual([1, 0]);
  expect(standardCalls).toBe(0);
  togglePlayerFullscreen(root);
  expect(counts()).toEqual([1, 1]);
});

test("supports Safari without an element fullscreen API", () => {
  const { root, counts } = player(false);
  enterPlayerFullscreen(root);
  enterPlayerFullscreen(root);
  expect(counts()).toEqual([1, 0]);
});

test("standard fullscreen is preferred when supported", async () => {
  let calls = 0;
  const { root, counts } = player(true, async () => { calls++; });
  enterPlayerFullscreen(root);
  await Promise.resolve();
  expect(calls).toBe(1);
  expect(counts()).toEqual([0, 0]);
});

test("a rejected element request tries native video and handles its errors", async () => {
  const { root, counts } = player(true, () => Promise.reject(new Error("unsupported")));
  enterPlayerFullscreen(root);
  await Promise.resolve();
  expect(counts()).toEqual([1, 0]);
});
