import type { Video } from "../api";
import { videoAfterFeedback, type CardFeedback } from "../videoCardKeep";

export function shelfVideosAfterFeedback(videos: Video[], feedback: ReadonlyMap<string, CardFeedback>): Video[] {
  return videos.filter((video) => video.watched !== 1 && (!feedback.has(video.video_id) || feedback.get(video.video_id) === "scheduled"));
}

export function feedVideosAfterFeedback(videos: Video[], feedback: ReadonlyMap<string, CardFeedback>, keepWatched: boolean): Video[] {
  return videos.flatMap((video) => {
    const action = feedback.get(video.video_id);
    if (!action) return [video];
    if (action === "unwatched" || (action === "watched" && keepWatched)) return [videoAfterFeedback(video, action)];
    return [];
  });
}
