import { strict as assert } from "node:assert";

const { getCachedImage } = await import("../src/imgcache");

const png = new Uint8Array(64);
png.set([0x89, 0x50, 0x4e, 0x47]);
const calls: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  calls.push(url);
  assert.equal(init?.redirect, "manual");
  if (url.includes("/evil")) return new Response(null, { status: 302, headers: { location: "https://internal.example/secret.png" } });
  if (url.includes("/hop")) return new Response(null, { status: 302, headers: { location: "https://i.ytimg.com/final.png" } });
  if (url.includes("internal.example")) throw new Error("must not be requested");
  return new Response(png, { headers: { "content-type": "image/png" } });
}) as typeof fetch;

assert.equal(await getCachedImage("https://i.ytimg.com/evil.png"), null);
assert.deepEqual(calls, ["https://i.ytimg.com/evil.png"]);

const followed = await getCachedImage("https://i.ytimg.com/hop.png");
assert.equal(followed?.contentType, "image/png");
assert.deepEqual(calls.slice(1), ["https://i.ytimg.com/hop.png", "https://i.ytimg.com/final.png"]);

console.log("RESULT image cache redirects passed");
