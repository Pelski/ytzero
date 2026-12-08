export const YOUTUBE_FETCH_TIMEOUT_MS = 30_000;

/** `fetch` for YouTube pages and APIs: a stalled connection must not hang a
 * sync forever. A caller-supplied signal is honoured alongside the timeout. */
export function youtubeFetch(url: string | URL, init: RequestInit = {}, timeoutMs = YOUTUBE_FETCH_TIMEOUT_MS): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(url, { ...init, signal });
}
