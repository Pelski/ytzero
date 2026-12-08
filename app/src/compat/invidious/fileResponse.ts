import { createReadStream, existsSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { parseByteRange } from "./byteRange";

/**
 * A downloaded file with the byte ranges a player seeks by.
 *
 * A request with no Range at all is a downloader, not a player: it gets the
 * whole file, because a bounded answer would be a truncated download.
 */
export function localFileResponse(path: string, rangeHeader: string | null | undefined, headOnly = false): Response | null {
  if (!existsSync(path)) return null;
  const size = statSync(path).size;
  const type = path.endsWith(".webm") ? "video/webm" : "video/mp4";
  const range = parseByteRange(rangeHeader, size);
  if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" } });
  if (!range) {
    return new Response(headOnly ? null : Bun.file(path), {
      headers: { "Content-Type": type, "Content-Length": String(size), "Accept-Ranges": "bytes", "Cache-Control": "private, no-store" },
    });
  }
  const length = range.end - range.start + 1;
  const headers = {
    "Content-Type": type,
    "Content-Length": String(length),
    "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
  };
  if (headOnly) return new Response(null, { status: 206, headers });
  // A bounded fs stream keeps both framing and cancellation correct in Bun.
  return new Response(Readable.toWeb(createReadStream(path, { start: range.start, end: range.end })) as unknown as ReadableStream, {
    status: 206,
    headers,
  });
}
