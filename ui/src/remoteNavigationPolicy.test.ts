import { describe, expect, test } from "bun:test";
import { DEFAULT_SHORTCUTS, resolveShortcutBindings } from "./keyboardShortcuts";
import { classifyRemoteKey, remoteKeyApplies, reservedLetterCodes, resolveArmedFieldKey, resolveBack, resolveTextFieldKey, type BackContext } from "./remoteNavigationPolicy";

const press = (key: string, code = key, modifiers: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey", boolean>> = {}) =>
  ({ key, code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifiers });

describe("key classification", () => {
  test("maps arrows and WASD to directions and marks letters", () => {
    expect(classifyRemoteKey(press("ArrowLeft"))).toEqual({ type: "direction", direction: "left", letter: false });
    expect(classifyRemoteKey(press("d", "KeyD"))).toEqual({ type: "direction", direction: "right", letter: true });
    expect(classifyRemoteKey(press("w", "KeyW"))).toEqual({ type: "direction", direction: "up", letter: true });
  });

  test("maps Enter and Space to activation and every back key to back", () => {
    expect(classifyRemoteKey(press("Enter"))?.type).toBe("activate");
    expect(classifyRemoteKey(press(" ", "Space"))?.type).toBe("activate");
    for (const key of ["Escape", "Backspace", "BrowserBack", "GoBack"]) expect(classifyRemoteKey(press(key))?.type).toBe("back");
  });

  test("leaves modified keys to the browser and the page", () => {
    expect(classifyRemoteKey(press("ArrowLeft", "ArrowLeft", { altKey: true }))).toBe(null);
    expect(classifyRemoteKey(press("a", "KeyA", { ctrlKey: true }))).toBe(null);
    expect(classifyRemoteKey(press("ArrowDown", "ArrowDown", { shiftKey: true }))).toBe(null);
    expect(classifyRemoteKey(press("Enter", "Enter", { shiftKey: true }))?.type).toBe("options");
  });

  test("opens card options with X or the context menu key", () => {
    expect(classifyRemoteKey(press("x", "KeyX"))?.type).toBe("options");
    expect(classifyRemoteKey(press("ContextMenu"))?.type).toBe("options");
  });
});

describe("WASD versus player shortcuts", () => {
  test("a player's default screenshot key S is reserved while a player is on screen", () => {
    const reserved = reservedLetterCodes(DEFAULT_SHORTCUTS, true);
    expect([...reserved]).toEqual(["KeyS"]);
    expect(classifyRemoteKey(press("s", "KeyS"), reserved)).toBe(null);
    expect(classifyRemoteKey(press("w", "KeyW"), reserved)?.type).toBe("direction");
  });

  test("the same letters navigate when no player is present", () => {
    const reserved = reservedLetterCodes(DEFAULT_SHORTCUTS, false);
    expect(reserved.size).toBe(0);
    expect(classifyRemoteKey(press("s", "KeyS"), reserved)).toEqual({ type: "direction", direction: "down", letter: true });
  });

  test("rebound and cleared shortcuts change which letters are reserved", () => {
    const rebound = resolveShortcutBindings(JSON.stringify({ version: 1, bindings: { screenshot: null, toggleMute: "KeyA", toggleCaptions: "Shift+KeyD" } }));
    expect([...reservedLetterCodes(rebound, true)]).toEqual(["KeyA"]);
  });

  test("arrows are never reserved: player shortcuts reach them through the controller", () => {
    expect(classifyRemoteKey(press("ArrowUp"), reservedLetterCodes(DEFAULT_SHORTCUTS, true))?.type).toBe("direction");
  });
});

describe("text fields keep the keyboard", () => {
  test("remote navigation never applies to a key while a field is being edited", () => {
    for (const [key, code] of [["ArrowUp", "ArrowUp"], ["ArrowDown", "ArrowDown"], ["ArrowLeft", "ArrowLeft"], ["ArrowRight", "ArrowRight"], ["w", "KeyW"], ["a", "KeyA"], ["s", "KeyS"], ["d", "KeyD"], ["x", "KeyX"], ["Enter", "Enter"], [" ", "Space"], ["Backspace", "Backspace"], ["Escape", "Escape"]]) {
      expect(remoteKeyApplies(classifyRemoteKey(press(key, code)), true)).toBe(false);
    }
  });

  test("the same keys do apply outside fields", () => {
    for (const [key, code] of [["ArrowUp", "ArrowUp"], ["s", "KeyS"], ["Enter", "Enter"], ["Backspace", "Backspace"]]) {
      expect(remoteKeyApplies(classifyRemoteKey(press(key, code)), false)).toBe(true);
    }
    expect(remoteKeyApplies(classifyRemoteKey(press("q", "KeyQ")), false)).toBe(false);
  });

  test("only Escape stops editing, and only when the field did not use it itself", () => {
    expect(resolveTextFieldKey("Escape", false)).toBe("arm");
    expect(resolveTextFieldKey("Escape", true)).toBe("native");
    for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Backspace", "Enter", " ", "w", "a", "s", "d", "Tab"]) {
      expect(resolveTextFieldKey(key, false)).toBe("native");
    }
  });
});

describe("armed fields wait for Enter", () => {
  const armed = (key: string, code = key, reserved: ReadonlySet<string> = new Set()) =>
    resolveArmedFieldKey(classifyRemoteKey(press(key, code), reserved), key.length === 1);

  test("Enter and Space start editing", () => {
    expect(armed("Enter")).toBe("edit");
    expect(armed(" ", "Space")).toBe("edit");
  });

  test("arrows, WASD and Back keep navigating instead of editing the text", () => {
    for (const [key, code] of [["ArrowDown", "ArrowDown"], ["ArrowLeft", "ArrowLeft"], ["w", "KeyW"], ["d", "KeyD"], ["Backspace", "Backspace"], ["Escape", "Escape"]]) {
      expect(armed(key, code)).toBe("remote");
    }
  });

  test("other printable keys, including a reserved shortcut letter, type nothing", () => {
    expect(armed("q", "KeyQ")).toBe("block");
    expect(armed("7", "Digit7")).toBe("block");
    expect(armed("s", "KeyS", new Set(["KeyS"]))).toBe("block");
  });

  test("non-printable keys such as Tab stay native", () => {
    expect(armed("Tab")).toBe("native");
    expect(armed("Home")).toBe("native");
  });
});

describe("back semantics", () => {
  const base: BackContext = { layerOpen: false, focusInGroup: false, handledByPage: false, fullscreen: false, canGoBack: true, atRoot: false };

  test("closes the topmost overlay before anything else, even in fullscreen or with history", () => {
    expect(resolveBack({ ...base, layerOpen: true, fullscreen: true, focusInGroup: true })).toBe("close-layer");
    expect(resolveBack({ ...base, layerOpen: true, handledByPage: true })).toBe("close-layer");
  });

  test("returns from a card's actions to the card before leaving the page", () => {
    expect(resolveBack({ ...base, focusInGroup: true })).toBe("focus-group-primary");
  });

  test("exits fullscreen before navigating", () => {
    expect(resolveBack({ ...base, fullscreen: true })).toBe("exit-fullscreen");
  });

  test("does nothing more when the page already consumed the key", () => {
    expect(resolveBack({ ...base, handledByPage: true, fullscreen: true })).toBe("none");
  });

  test("navigates back in history, else home, else stays", () => {
    expect(resolveBack(base)).toBe("history-back");
    expect(resolveBack({ ...base, canGoBack: false })).toBe("go-home");
    expect(resolveBack({ ...base, canGoBack: false, atRoot: true })).toBe("none");
  });
});
