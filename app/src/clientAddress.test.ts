import { describe, expect, test } from "bun:test";
import { createClientAddressResolver, requestClientAddress } from "./clientAddress";

const headers = (map: Record<string, string>) => (name: string) => map[name];

describe("client address", () => {
  const resolve = createClientAddressResolver(undefined);

  test("an untrusted peer's forwarded headers are ignored", () => {
    expect(resolve("203.0.113.9", headers({ "x-forwarded-for": "9.9.9.9", "cf-connecting-ip": "8.8.8.8", "x-real-ip": "7.7.7.7" }))).toBe("203.0.113.9");
  });

  test("a trusted proxy contributes the right-most untrusted hop, never a client-supplied one", () => {
    expect(resolve("127.0.0.1", headers({ "x-forwarded-for": "6.6.6.6, 198.51.100.4, 10.0.0.2" }))).toBe("198.51.100.4");
    expect(resolve("::ffff:10.1.2.3", headers({ "x-forwarded-for": "198.51.100.4" }))).toBe("198.51.100.4");
  });

  test("a LAN client behind a LAN proxy keeps its own address", () => {
    expect(resolve("192.168.1.2", headers({ "x-forwarded-for": "192.168.1.50" }))).toBe("192.168.1.50");
  });

  test("a trusted peer without usable forwarding is identified by the peer; garbage hops are skipped", () => {
    expect(resolve("127.0.0.1", headers({}))).toBe("127.0.0.1");
    expect(resolve("127.0.0.1", headers({ "x-forwarded-for": "not-an-ip, <script>" }))).toBe("127.0.0.1");
    expect(resolve("127.0.0.1", headers({ "cf-connecting-ip": "198.51.100.7" }))).toBe("198.51.100.7");
  });

  test("YTZERO_TRUSTED_PROXIES replaces the default trust", () => {
    const custom = createClientAddressResolver("203.0.113.0/24, 2001:db8::1");
    expect(custom("203.0.113.5", headers({ "x-forwarded-for": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(custom("127.0.0.1", headers({ "x-forwarded-for": "198.51.100.4" }))).toBe("127.0.0.1");
    expect(custom("2001:db8::1", headers({ "x-forwarded-for": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(createClientAddressResolver("none")("127.0.0.1", headers({ "x-forwarded-for": "198.51.100.4" }))).toBe("127.0.0.1");
  });

  test("without a peer, requests never share a key", () => {
    const c = { req: { raw: new Request("http://x/"), header: () => "1.2.3.4" } };
    expect(requestClientAddress(c)).not.toBe(requestClientAddress(c));
  });

  test("the peer comes from the Bun server passed as env", () => {
    const server = { requestIP: () => ({ address: "198.51.100.8" }) };
    const c = { env: server, req: { raw: new Request("http://x/"), header: () => "1.2.3.4" } };
    expect(requestClientAddress(c)).toBe("198.51.100.8");
  });
});
