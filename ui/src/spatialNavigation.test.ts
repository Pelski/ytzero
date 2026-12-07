import { describe, expect, test } from "bun:test";
import { directionalScore, pickNearest, pickNext, resolveGroupEntry, resolveGroupExit, resolveMove, topmostLayer, type NavItem, type Rect } from "./spatialNavigation";

const box = (left: number, top: number, width: number, height: number): Rect => ({ left, top, right: left + width, bottom: top + height });
const item = (id: string, rect: Rect, extra: Partial<NavItem> = {}): NavItem => ({ id, rect, layer: null, ...extra });

/** 3 columns x 3 rows of 100x60 cards with 20px gaps, ids "r{row}c{col}". */
const grid = () => Array.from({ length: 9 }, (_, index) => {
  const row = Math.floor(index / 3);
  const col = index % 3;
  return item(`r${row}c${col}`, box(200 + col * 120, row * 80, 100, 60));
});
const move = (items: NavItem[], activeId: string | null, direction: "left" | "right" | "up" | "down", openLayers: string[] = []) => resolveMove({ items, activeId, direction, openLayers });

describe("directional selection", () => {
  test("moves between neighbours of a grid in every direction", () => {
    const items = grid();
    expect(move(items, "r1c1", "right")).toBe("r1c2");
    expect(move(items, "r1c1", "left")).toBe("r1c0");
    expect(move(items, "r1c1", "up")).toBe("r0c1");
    expect(move(items, "r1c1", "down")).toBe("r2c1");
  });

  test("stops at the edge of the grid instead of wrapping", () => {
    const items = grid();
    expect(move(items, "r0c0", "up")).toBe(null);
    expect(move(items, "r0c0", "left")).toBe(null);
    expect(move(items, "r2c2", "down")).toBe(null);
    expect(move(items, "r2c2", "right")).toBe(null);
  });

  test("prefers the aligned candidate over a closer diagonal one", () => {
    const items = [
      item("from", box(0, 100, 100, 60)),
      item("diagonal", box(105, 175, 100, 60)),
      item("aligned", box(130, 100, 100, 60)),
    ];
    expect(move(items, "from", "right")).toBe("aligned");
  });

  test("enters a tall neighbour on the row that matches the focused element's height", () => {
    const sidebar = [0, 1, 2, 3, 4, 5].map((index) => item(`nav${index}`, box(0, index * 44, 180, 40)));
    const cards = [item("card0", box(220, 0, 300, 170)), item("card1", box(220, 190, 300, 170))];
    expect(move([...sidebar, ...cards], "nav5", "right")).toBe("card1");
    expect(move([...sidebar, ...cards], "nav0", "right")).toBe("card0");
    expect(move([...sidebar, ...cards], "card1", "left")).toBe("nav5");
  });

  test("ignores elements that lie behind or beside in the pressed direction", () => {
    const from = box(100, 100, 100, 100);
    expect(directionalScore(from, box(300, 100, 50, 50), "left")).toBe(null);
    expect(directionalScore(from, box(100, 300, 50, 50), "up")).toBe(null);
    expect(directionalScore(from, box(120, 120, 20, 20), "right")).toBe(null);
    expect(directionalScore(from, box(300, 100, 50, 50), "right") !== null).toBe(true);
  });

  test("keeps DOM order when candidates tie", () => {
    const from = box(0, 0, 100, 100);
    const first = { id: "first", rect: box(0, 150, 100, 50) };
    const second = { id: "second", rect: box(0, 150, 100, 50) };
    expect(pickNext(from, "down", [first, second])?.id).toBe("first");
  });

  test("pickNearest ignores direction", () => {
    const from = box(0, 0, 10, 10);
    expect(pickNearest(from, [{ id: "far", rect: box(500, 500, 10, 10) }, { id: "near", rect: box(-30, 2, 10, 10) }])?.id).toBe("near");
    expect(pickNearest(from, [])).toBe(null);
  });
});

describe("scope trapping", () => {
  const page = [item("page-a", box(0, 0, 100, 40)), item("page-b", box(0, 60, 100, 40))];
  const dialog = [item("dialog-a", box(300, 0, 100, 40), { layer: "layer-0" }), item("dialog-b", box(300, 60, 100, 40), { layer: "layer-0" })];

  test("the topmost open layer owns navigation", () => {
    expect(topmostLayer([])).toBe(null);
    expect(topmostLayer(["layer-0", "layer-1"])).toBe("layer-1");
  });

  test("never leaves the open dialog, even when a page element is closer", () => {
    const items = [...page, ...dialog];
    expect(move(items, "dialog-a", "left", ["layer-0"])).toBe(null);
    expect(move(items, "dialog-a", "down", ["layer-0"])).toBe("dialog-b");
  });

  test("enters the scope at the nearest element when focus is outside it", () => {
    const items = [...page, ...dialog];
    expect(move(items, "page-a", "right", ["layer-0"])).toBe("dialog-a");
    expect(move(items, "page-b", "right", ["layer-0"])).toBe("dialog-b");
  });

  test("falls back to the first element of the scope when nothing is focused", () => {
    expect(move([...page, ...dialog], null, "down", ["layer-0"])).toBe("dialog-a");
    expect(move([...page, ...dialog], null, "down")).toBe("page-a");
  });

  test("an inner layer traps inside an outer one", () => {
    const inner = [item("menu-a", box(500, 0, 80, 30), { layer: "layer-1" }), item("menu-b", box(500, 40, 80, 30), { layer: "layer-1" })];
    const items = [...page, ...dialog, ...inner];
    expect(move(items, "menu-a", "left", ["layer-0", "layer-1"])).toBe(null);
    expect(move(items, "dialog-a", "right", ["layer-0", "layer-1"])).toBe("menu-a");
  });

  test("returns null when the scope has no elements", () => {
    expect(move(page, "page-a", "down", ["layer-0"])).toBe(null);
  });
});

describe("groups and containers", () => {
  const card = (name: string, left: number) => [
    item(`${name}:thumb`, box(left, 0, 200, 112), { group: name, primary: true }),
    item(`${name}:menu`, box(left + 160, 8, 32, 32), { group: name }),
    item(`${name}:channel`, box(left, 120, 120, 20), { group: name }),
  ];
  const cards = [...card("a", 0), ...card("b", 240)];

  test("plain arrows visit one stop per card", () => {
    expect(move(cards, "a:thumb", "right")).toBe("b:thumb");
    expect(move(cards, "a:thumb", "down")).toBe(null);
  });

  test("the options entry reaches a card's secondary stops and Back returns to the thumbnail", () => {
    expect(resolveGroupEntry(cards, "a:thumb")).toBe("a:menu");
    expect(resolveGroupEntry(cards, "a:menu")).toBe(null);
    expect(resolveGroupExit(cards, "a:menu")).toBe("a:thumb");
    expect(resolveGroupExit(cards, "a:thumb")).toBe(null);
  });

  test("arrows stay inside the card's stops first, then leave it", () => {
    expect(move(cards, "a:menu", "down")).toBe("a:channel");
    expect(move(cards, "a:channel", "up")).toBe("a:thumb");
    expect(move(cards, "a:channel", "right")).toBe("a:menu");
    expect(move(cards, "a:menu", "right")).toBe("b:thumb");
  });

  test("the player container is entered with Down and left again with Up", () => {
    const items = [
      item("above", box(0, 0, 600, 40)),
      item("player", box(0, 60, 600, 340), { enters: true }),
      item("play", box(10, 360, 40, 30), { parent: "player" }),
      item("fullscreen", box(550, 360, 40, 30), { parent: "player" }),
      item("related", box(0, 420, 600, 60)),
    ];
    expect(move(items, "player", "down")).toBe("play");
    expect(move(items, "play", "right")).toBe("fullscreen");
    expect(move(items, "fullscreen", "up")).toBe("player");
    expect(move(items, "player", "up")).toBe("above");
    expect(move(items, "play", "down")).toBe("related");
  });
});
