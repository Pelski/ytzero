import { api } from "./api";

// Converting a long AV1 download to H.264 for a TV can take several minutes.
const PREPARE_TIMEOUT_MS = 20 * 60_000;
const PREPARE_POLL_MS = 3000;

export interface RemoteMediaSource {
  ticket: string;
  /** Absolute URL a TV can fetch without cookies. */
  url: string;
  contentType: "hls" | "progressive";
}

/**
 * Exchange the browser session for a media ticket a Cast or AirPlay receiver
 * can use. Waits while the server converts an incompatible download and
 * reports that wait through `onPreparing`.
 */
export async function requestRemoteMediaSource(videoId: string, options: { onPreparing?: () => void; signal?: AbortSignal } = {}): Promise<RemoteMediaSource> {
  const deadline = Date.now() + PREPARE_TIMEOUT_MS;
  let source = await api.castTicket(videoId);
  while ("preparing" in source && Date.now() < deadline) {
    options.onPreparing?.();
    await new Promise((resolve) => setTimeout(resolve, PREPARE_POLL_MS));
    options.signal?.throwIfAborted();
    source = await api.castTicket(videoId);
  }
  if ("preparing" in source) throw new Error("media preparation timed out");
  return { ticket: source.ticket, url: new URL(source.url, window.location.href).href, contentType: source.content_type };
}
