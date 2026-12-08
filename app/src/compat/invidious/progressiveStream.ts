import { parseAudioContentRange } from "../../audioRange";

/**
 * One complete body assembled from the bounded range answers the progressive
 * streaming module produces, for clients that issue a single plain GET (a
 * downloader) and would save a truncated file from a partial answer.
 *
 * Chunks are requested one at a time as the consumer pulls, so memory stays at
 * one chunk and a cancelled download stops fetching.
 */
export const MAX_ASSEMBLED_BYTES = 4 * 1024 * 1024 * 1024;
const BUSY_RETRIES = 5;

export type RangeFetcher = (range: string) => Promise<Response | null>;

async function fetchChunk(fetchRange: RangeFetcher, range: string, signal: AbortSignal | undefined): Promise<Response | null> {
  for (let attempt = 0; attempt <= BUSY_RETRIES; attempt += 1) {
    const response = await fetchRange(range);
    if (response?.status !== 429) return response;
    await response.body?.cancel().catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    if (signal?.aborted) return null;
  }
  return null;
}

/** The representation length and first byte range from a 206, so HEAD can answer without a body. */
export async function probeLength(fetchRange: RangeFetcher): Promise<number | null> {
  const response = await fetchRange("bytes=0-0");
  if (!response || response.status !== 206) { await response?.body?.cancel().catch(() => {}); return null; }
  const range = parseAudioContentRange(response.headers.get("content-range"));
  await response.body?.cancel().catch(() => {});
  return range?.total ?? null;
}

export async function assembledResponse(fetchRange: RangeFetcher, signal?: AbortSignal): Promise<Response | null> {
  const first = await fetchChunk(fetchRange, "bytes=0-", signal);
  if (!first || first.status !== 206) { await first?.body?.cancel().catch(() => {}); return null; }
  const range = parseAudioContentRange(first.headers.get("content-range"));
  if (!range || range.start !== 0 || range.total > MAX_ASSEMBLED_BYTES) { await first.body?.cancel().catch(() => {}); return null; }
  const firstChunk = new Uint8Array(await first.arrayBuffer());
  let next = range.end + 1;
  let started = false;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(firstChunk);
        if (next >= range.total) controller.close();
        return;
      }
      const response = await fetchChunk(fetchRange, `bytes=${next}-`, signal);
      const chunkRange = response?.status === 206 ? parseAudioContentRange(response.headers.get("content-range")) : null;
      if (!response || !chunkRange || chunkRange.start !== next || chunkRange.total !== range.total) {
        await response?.body?.cancel().catch(() => {});
        controller.error(new Error("progressive stream ended early"));
        return;
      }
      controller.enqueue(new Uint8Array(await response.arrayBuffer()));
      next = chunkRange.end + 1;
      if (next >= range.total) controller.close();
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "video/mp4", "Content-Length": String(range.total), "Accept-Ranges": "bytes", "Cache-Control": "private, no-store" },
  });
}
