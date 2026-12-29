import { describe, expect, test } from "bun:test";
import { PagedLoader, type PagedLoadState } from "./pagedLoader";

type Page = { items: string[]; hasMore: boolean };

function harness() {
  let list: string[] = [];
  let state: PagedLoadState | undefined;
  const pending = new Map<string, { resolve: (page: Page) => void; reject: (error: Error) => void }>();
  const loader = new PagedLoader<string>((items, first) => { list = first ? items : [...list, ...items]; }, (next) => { state = next; });
  const query = (name: string) => (page: number) =>
    new Promise<Page>((resolve, reject) => { pending.set(`${name}:${page}`, { resolve, reject }); });
  const answer = (request: string, hasMore = true) => pending.get(request)!.resolve({ items: [request], hasMore });
  return { loader, query, answer, pending, list: () => list, state: () => state! };
}

describe("PagedLoader", () => {
  test("drops a page of the previous selection that answers after the new list", async () => {
    const h = harness();
    const all = h.loader.start(h.query("all"));
    h.answer("all:0");
    await all;
    const stale = h.loader.loadMore();
    const tag = h.loader.start(h.query("tag"));
    h.answer("tag:0");
    await tag;
    h.answer("all:1");
    await stale;
    expect(h.list()).toEqual(["tag:0"]);
    const more = h.loader.loadMore();
    h.answer("tag:1", false);
    await more;
    expect(h.list()).toEqual(["tag:0", "tag:1"]);
    expect(h.state().hasMore).toBe(false);
  });

  test("a reload after a slow refresh uses the selection made meanwhile", async () => {
    const h = harness();
    const all = h.loader.start(h.query("all"));
    h.answer("all:0");
    await all;
    const tag = h.loader.start(h.query("tag"));
    h.answer("tag:0");
    await tag;
    h.pending.clear();
    const refreshed = h.loader.reload();
    expect([...h.pending.keys()]).toEqual(["tag:0"]);
    h.answer("tag:0");
    await refreshed;
    expect(h.list()).toEqual(["tag:0"]);
  });

  test("asks for one next page at a time and never while the first page loads", async () => {
    const h = harness();
    const all = h.loader.start(h.query("all"));
    void h.loader.loadMore();
    expect([...h.pending.keys()]).toEqual(["all:0"]);
    h.answer("all:0");
    await all;
    void h.loader.loadMore();
    void h.loader.loadMore();
    expect([...h.pending.keys()]).toEqual(["all:0", "all:1"]);
  });

  test("retries the page that failed instead of skipping it", async () => {
    const h = harness();
    const all = h.loader.start(h.query("all"));
    h.answer("all:0");
    await all;
    const failing = h.loader.loadMore();
    h.pending.get("all:1")!.reject(new Error("offline"));
    expect(await failing.then(() => "loaded", (error: Error) => error.message)).toBe("offline");
    expect(h.state()).toEqual({ loading: false, loadingMore: false, hasMore: true, failed: true });
    const retry = h.loader.loadMore();
    h.answer("all:1");
    await retry;
    expect(h.list()).toEqual(["all:0", "all:1"]);
    expect(h.state().failed).toBe(false);
  });
});
