import { describe, expect, test } from "bun:test";
import { FocusTargets } from "./focusTargets";

describe("focus after an item leaves its list", () => {
  const ids = ["a", "b", "c"];
  const mounted = () => {
    const targets = new FocusTargets<string>();
    for (const id of ids) targets.register(id, `view:${id}`);
    return targets;
  };

  test("goes to the item that takes its place, or back from the end", () => {
    const targets = mounted();
    expect(targets.neighbour(ids, "b")?.()).toBe("view:c");
    expect(targets.neighbour(ids, "c")?.()).toBe("view:b");
    expect(targets.neighbour(["a"], "a")).toBeUndefined();
    expect(targets.neighbour(ids, "missing")).toBeUndefined();
  });

  test("finds the current view of a card that was mounted again in another row", () => {
    const targets = mounted();
    const next = targets.neighbour(ids, "a")!;
    targets.register("a", null);
    targets.register("b", null);
    targets.register("b", "view:b again");
    expect(next()).toBe("view:b again");
  });

  test("keeps one ref per item until its forwarded target changes", () => {
    const targets = new FocusTargets<string>();
    const seen: Array<string | null> = [];
    const forward = (view: string | null) => { seen.push(view); };
    expect(targets.refFor("a")).toBe(targets.refFor("a"));
    const first = targets.refFor("a", forward);
    expect(first).toBe(targets.refFor("a", forward));
    first("view");
    expect([targets.get("a"), seen]).toEqual(["view", ["view"]]);
  });
});
