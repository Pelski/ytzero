import { api } from "./api";

const PREPARE_TIMEOUT_MS = 90_000;

export interface RemoteMediaSource {
  ticket: string;
  /** Absolute URL a TV can fetch without cookies. */
  url: string;
  contentType: "hls" | "progressive";
}

/**
 * Exchange the browser session for a media ticket a Cast or AirPlay receiver
 * can use. Waits while the server converts an incompatible download.
 */
export async function requestRemoteMediaSource(videoId: string): Promise<RemoteMediaSource> {
  const deadline = Date.now() + PREPARE_TIMEOUT_MS;
  let source = await api.castTicket(videoId);
  while ("preparing" in source && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    source = await api.castTicket(videoId);
  }
  if ("preparing" in source) throw new Error("media preparation timed out");
  return { ticket: source.ticket, url: new URL(source.url, window.location.href).href, contentType: source.content_type };
}
