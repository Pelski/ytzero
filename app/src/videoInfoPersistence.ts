import { database } from "./database";
import type { VideoInfo } from "./youtube";
import { DIRECT_VIDEO_INFO_UPSERT_SQL } from "./videoUpserts";
import { inferIsShortFromMetadata } from "./shortClassification";

/** Persist the watch page's display title alongside the uploader's own title. */
export async function persistDirectVideoInfo(info: VideoInfo): Promise<void> {
  await database.prepare(DIRECT_VIDEO_INFO_UPSERT_SQL).run(
    info.videoId,
    info.channelId,
    info.title,
    info.uploaderTitle,
    info.description,
    info.thumbnail,
    info.publishedAt,
    info.liveStatus,
    info.viewCount,
    info.duration,
    info.embeddable === null ? null : Number(info.embeddable),
  );
  if (inferIsShortFromMetadata(info.title, info.duration) === false) {
    await database.prepare("UPDATE videos SET is_short = 0 WHERE video_id = ? AND is_short IS NULL").run(info.videoId);
  }
}
