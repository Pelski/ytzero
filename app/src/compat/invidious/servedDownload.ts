import { existsSync } from "node:fs";
import { ensureMobilePlayback, getDownload } from "../../downloader";
import { mediaPrepared } from "../../nativePlayback";

export interface ServedDownload {
  /** An H.264/AAC MP4: the download itself when it already is one, otherwise its converted copy. */
  path: string;
  height: number;
}

/**
 * The kept copy of a video, in the one form every client can play.
 *
 * Downloads default to the best video and audio YouTube has, usually AV1 or
 * VP9 with Opus, which AVPlayer cannot decode. Handing such a file to a client
 * that was told H.264/AAC is a video that never starts. Conversion is the same
 * cached one the application's own native playback waits for; until it is ready
 * (or when it is impossible) there is no served download, and the caller offers
 * the progressive relay instead.
 */
export async function servedDownload(userId: number, videoId: string): Promise<ServedDownload | null> {
  const download = await getDownload(userId, videoId);
  if (download?.status !== "done" || !download.path || !existsSync(download.path)) return null;
  if (!await mediaPrepared(download.path)) return null;
  const prepared = await ensureMobilePlayback(download.path);
  if (!prepared) return null;
  const quality = Number(download.quality);
  return { path: prepared.path, height: Number.isFinite(quality) && quality > 0 ? quality : 720 };
}
