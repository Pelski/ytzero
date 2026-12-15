import { BlockList, isIP } from "node:net";
import { log } from "./logger";

/**
 * Where a request really came from. The TCP peer is the only address a client
 * cannot choose, so forwarded headers (X-Forwarded-For, X-Real-IP,
 * CF-Connecting-IP) are honoured only when the peer is a trusted reverse proxy.
 * By default that means loopback and private-network peers; YTZERO_TRUSTED_PROXIES
 * (comma-separated IPs or CIDRs, `none` for no proxy) replaces that default.
 */
const DEFAULT_TRUSTED = [
  "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16",
  "::1", "fc00::/7", "fe80::/10",
];

const bareAddress = (value: string): string => {
  let address = value.trim();
  if (address.startsWith("[")) address = address.slice(1, address.indexOf("]") > 0 ? address.indexOf("]") : undefined);
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(address)) address = address.slice(0, address.lastIndexOf(":"));
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  return mapped ? mapped[1]! : address;
};

const validAddress = (value: string | undefined): string | null => {
  if (!value) return null;
  const address = bareAddress(value);
  return isIP(address) ? address : null;
};

function trustList(spec: string | undefined): BlockList {
  const list = new BlockList();
  const entries = spec === undefined ? DEFAULT_TRUSTED : spec.split(",").map((entry) => entry.trim()).filter((entry) => entry && entry.toLowerCase() !== "none");
  for (const entry of entries) {
    const [base = "", prefix] = entry.split("/");
    const address = validAddress(base);
    const family = address ? (isIP(address) === 4 ? "ipv4" : "ipv6") : null;
    try {
      if (!address || !family) throw new Error("not an IP address");
      if (prefix === undefined) list.addAddress(address, family);
      else list.addSubnet(address, Number(prefix), family);
    } catch {
      log.warn("client_address.invalid_trusted_proxy", { entry });
    }
  }
  return list;
}

export function createClientAddressResolver(trustedProxies: string | undefined) {
  const trusted = trustList(trustedProxies);
  const isTrusted = (address: string) => trusted.check(address, isIP(address) === 4 ? "ipv4" : "ipv6");

  /** Address of the connected peer, or of the real client when the peer is a trusted proxy. */
  function resolve(peer: string | undefined, header: (name: string) => string | undefined): string | null {
    const peerAddress = validAddress(peer);
    if (!peerAddress) return null;
    if (!isTrusted(peerAddress)) return peerAddress;
    // Hops are appended left to right, so the right-most one that is not itself a
    // proxy is the last address a trusted proxy actually saw; anything left of it
    // is client-supplied. A chain made only of proxies falls back to its first hop.
    const hops = (header("x-forwarded-for") ?? "").split(",").map(validAddress).filter((hop): hop is string => hop !== null);
    for (let i = hops.length - 1; i >= 0; i--) if (!isTrusted(hops[i]!)) return hops[i]!;
    return hops[0] ?? validAddress(header("x-real-ip")) ?? validAddress(header("cf-connecting-ip")) ?? peerAddress;
  }
  /** True when the connected peer itself is a trusted reverse proxy. */
  resolve.isTrustedProxy = (peer: string | undefined): boolean => {
    const peerAddress = validAddress(peer);
    return peerAddress !== null && isTrusted(peerAddress);
  };
  return resolve;
}

const resolveDefault = createClientAddressResolver(process.env.YTZERO_TRUSTED_PROXIES);

type RequestContext = { env?: unknown; req: { raw: Request; header(name: string): string | undefined } };

/** The peer's address from the Bun server handed to `fetch` as Hono's env, if any. */
function peerAddress(c: RequestContext): string | undefined {
  const env = c.env as { server?: unknown; requestIP?: unknown } | undefined;
  const server = (env && "server" in env ? env.server : env) as { requestIP?: (request: Request) => { address: string } | null } | undefined;
  return server?.requestIP?.(c.req.raw)?.address;
}

/**
 * Key identifying the requester for rate limits. When the runtime exposes no peer
 * (in-process requests), each request gets its own key: callers share no bucket,
 * so one anonymous client can never lock out another.
 */
export function requestClientAddress(c: RequestContext, resolve = resolveDefault): string {
  return resolve(peerAddress(c), (name) => c.req.header(name)) ?? `no-peer:${crypto.randomUUID()}`;
}

/** The connected peer's own address: the one address a client cannot choose. Undefined for in-process requests. */
export function requestPeerAddress(c: RequestContext): string | undefined {
  return validAddress(peerAddress(c)) ?? undefined;
}

/**
 * Whether headers that only a reverse proxy may set (the proxy-header login
 * identity and its groups) can be believed for this request: the connected peer
 * must be a trusted proxy. In-process requests have no peer and are trusted.
 */
export function requestFromTrustedProxy(c: RequestContext, resolve = resolveDefault): boolean {
  const peer = peerAddress(c);
  return peer === undefined || resolve.isTrustedProxy(peer);
}
