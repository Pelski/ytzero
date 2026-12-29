import { describe, expect, test } from "bun:test";
import { gridRows, isGridBottom, type GridSection } from "./gridRows";

const items = (count: number, prefix = "") => Array.from({ length: count }, (_, i) => `${prefix}${i}`);
const bottom = (count: number, columns: number, sections?: GridSection[]) =>
  Array.from({ length: count }, (_, i) => i).filter((i) => isGridBottom(i, count, columns, sections));

describe("gridRows", () => {
  for (const columns of [3, 4, 5]) {
    for (let remainder = 1; remainder < columns; remainder++) {
      test(`appending keeps every existing row (${columns} columns, ${remainder} in the last one)`, () => {
        const before = items(columns * 2 + remainder);
        const after = [...before, ...items(columns * 2, "new-")];
        const oldRows = gridRows(before, columns);
        const newRows = gridRows(after, columns);
        expect(newRows.slice(0, 3).map((row) => row.key)).toEqual(oldRows.map((row) => row.key));
        expect(newRows[2]!.items.slice(0, remainder)).toEqual(oldRows[2]!.items);
        expect(newRows.flatMap((row) => row.items.map((entry) => entry.item))).toEqual(after);
      });
    }
  }

  test("removing an item leaves the remaining cards of every row in their row", () => {
    const before = gridRows(items(12), 4);
    const after = gridRows(items(12).filter((item) => item !== "4"), 4);
    expect(after.map((row) => row.key)).toEqual(before.map((row) => row.key));
    expect(after[1]!.items.map((entry) => entry.item)).toEqual(["5", "6", "7", "8"]);
  });

  test("each section starts a labelled row and keeps the feed-wide index", () => {
    const rows = gridRows(items(7), 4, [{ label: "Today", count: 5 }, { label: "Yesterday", count: 2 }]);
    expect(rows.map((row) => [row.label, row.items.map((entry) => entry.index)])).toEqual([["Today", [0, 1, 2, 3]], [undefined, [4]], ["Yesterday", [5, 6]]]);
    expect(new Set(rows.map((row) => row.key)).size).toBe(3);
    expect(gridRows([], 4, [])).toEqual([]);
  });
});

describe("isGridBottom", () => {
  test("covers every bottom column, including above an incomplete last row", () => {
    expect(bottom(10, 4)).toEqual([6, 7, 8, 9]);
    expect(bottom(12, 4)).toEqual([8, 9, 10, 11]);
    expect(isGridBottom(-1, 10, 4)).toBe(false);
    expect(isGridBottom(10, 10, 4)).toBe(false);
  });

  test("follows section breaks", () => {
    // 0 1 2 3 | 4 5 6 · 7 8
    expect(bottom(9, 4, [{ label: "a", count: 7 }, { label: "b", count: 2 }])).toEqual([6, 7, 8]);
    // 0 · 1 2 3
    expect(bottom(4, 4, [{ label: "a", count: 1 }, { label: "b", count: 3 }])).toEqual([1, 2, 3]);
    // 0 1 · 2 3 4 5 | 6
    expect(bottom(7, 4, [{ label: "a", count: 2 }, { label: "b", count: 5 }])).toEqual([3, 4, 5, 6]);
  });
});
