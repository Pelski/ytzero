import { requestClientAddress, requestPeerAddress } from "./clientAddress";
import { createLoginThrottle } from "./loginThrottle";

// Starting a login or pairing flow needs no session and stores a row until it
// expires, so one client could otherwise fill the table. Counted per client
// address and per connected peer; generous for people, tight for a loop.
const starts = createLoginThrottle(Date.now, { perUsername: Number.POSITIVE_INFINITY, perAddress: 30, perPeer: 300 });

type RequestContext = Parameters<typeof requestClientAddress>[0];

/** Record one anonymous flow start; returns the seconds to wait when the caller is over the limit, else 0. */
export function anonymousFlowRetryAfter(c: RequestContext): number {
  const address = requestClientAddress(c);
  const peer = requestPeerAddress(c);
  const retryAfter = starts.retryAfter(address, "", peer);
  if (retryAfter === 0) starts.fail(address, "", peer);
  return retryAfter;
}
