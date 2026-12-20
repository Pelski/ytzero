import { currentYouTubeTrafficPriority, recordYouTubeResponse, youtubeTraffic, youtubeTrafficKindForUrl } from "./youtubeTraffic";

export const YOUTUBE_FETCH_TIMEOUT_MS = 30_000;

/** `fetch` for YouTube pages and APIs: a stalled connection must not hang a
 * sync forever. A caller-supplied signal is honoured alongside the timeout.
 * Every request spends the adaptive YouTube budget; background work waits for it. */
export async function youtubeFetch(url: string | URL, init: RequestInit = {}, timeoutMs = YOUTUBE_FETCH_TIMEOUT_MS): Promise<Response> {
  const kind = youtubeTrafficKindForUrl(url);
  const priority = currentYouTubeTrafficPriority();
  await youtubeTraffic.acquire(priority, kind);
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal });
  } catch (error) {
    youtubeTraffic.record(kind, "error", priority);
    throw error;
  }
  recordYouTubeResponse(response, kind, priority);
  return response;
}
