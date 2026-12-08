import { afterEach, describe, expect, test } from "bun:test";
import { http, invalidatePageGets, pageGet } from "./apiHttp";

const realFetch = globalThis.fetch;
let calls: Array<{ path: string; method: string }>;
let failNext: boolean;

function setup() {
  calls = [];
  failNext = false;
  invalidatePageGets();
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ path: String(input), method: init?.method ?? "GET" });
    return failNext
      ? new Response("{}", { status: 500 })
      : new Response(JSON.stringify({ n: calls.length }), { status: 200 });
  }) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("page-lifetime GET cache", () => {
  test("serves repeated reads from one request", async () => {
    setup();
    const first = await pageGet("settings", "/settings");
    const second = await pageGet("settings", "/settings");
    expect(second).toBe(first);
    expect(calls.length).toBe(1);
  });

  test("a read that needs the server's current answer refetches and becomes the shared copy", async () => {
    setup();
    await pageGet("settings", "/settings");
    const fresh = await pageGet("settings", "/settings", { fresh: true });
    expect(await pageGet("settings", "/settings")).toBe(fresh);
    expect(calls.length).toBe(2);
  });

  test("any write invalidates cached reads", async () => {
    setup();
    await pageGet("plugins", "/plugins");
    await http("/plugins/social", { method: "PUT", body: "{}" });
    await pageGet("plugins", "/plugins");
    expect(calls.map((call) => call.method)).toEqual(["GET", "PUT", "GET"]);
  });

  test("failed reads are not kept", async () => {
    setup();
    failNext = true;
    const rejected = await pageGet("child-status", "/child/status").then(() => false, () => true);
    expect(rejected).toBe(true);
    failNext = false;
    await pageGet("child-status", "/child/status");
    expect(calls.length).toBe(2);
  });
});
