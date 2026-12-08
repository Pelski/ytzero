import { describe, expect, test } from "bun:test";
import { assembledResponse, probeLength, type RangeFetcher } from "./progressiveStream";

/** A stand-in for the progressive streaming module: answers bounded 4-byte chunks of a known file. */
function chunked(content: string, calls: string[] = []): RangeFetcher {
  const bytes = new TextEncoder().encode(content);
  return async (range) => {
    calls.push(range);
    const start = Number(/bytes=(\d+)-/.exec(range)![1]);
    if (start >= bytes.length) return new Response(null, { status: 416 });
    const requestedEnd = /bytes=\d+-(\d+)/.exec(range)?.[1];
    const end = Math.min(requestedEnd ? Number(requestedEnd) : Infinity, start + 3, bytes.length - 1);
    return new Response(bytes.slice(start, end + 1), { status: 206, headers: { "Content-Range": `bytes ${start}-${end}/${bytes.length}` } });
  };
}

describe("progressive stream assembly", () => {
  test("joins bounded range answers into one complete body with its real length", async () => {
    const calls: string[] = [];
    const response = (await assembledResponse(chunked("0123456789abc", calls)))!;
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("13");
    expect(await response.text()).toBe("0123456789abc");
    expect(calls).toEqual(["bytes=0-", "bytes=4-", "bytes=8-", "bytes=12-"]);
  });

  test("a body that fits in one chunk needs one request", async () => {
    const calls: string[] = [];
    expect(await (await assembledResponse(chunked("abc", calls)))!.text()).toBe("abc");
    expect(calls).toEqual(["bytes=0-"]);
  });

  test("fails the stream instead of delivering a silently truncated file", async () => {
    let served = 0;
    const flaky: RangeFetcher = async (range) => {
      if (served++ > 0) return null;
      return chunked("0123456789")(range);
    };
    const response = (await assembledResponse(flaky))!;
    await expect(response.text()).rejects.toThrow();
  });

  test("refuses a source that does not answer a range", async () => {
    expect(await assembledResponse(async () => new Response("whole", { status: 200 }))).toBeNull();
    expect(await assembledResponse(async () => null)).toBeNull();
  });

  test("reads the length for HEAD without a body", async () => {
    expect(await probeLength(chunked("0123456789"))).toBe(10);
    expect(await probeLength(async () => null)).toBeNull();
  });
});
