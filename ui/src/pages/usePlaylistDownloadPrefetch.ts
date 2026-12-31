import { useEffect, useRef } from "react";
import { api } from "../api";
import type { PlaybackQueueContext } from "../playbackQueue";

export function isPrefetchQueue(queue: PlaybackQueueContext | null): queue is PlaybackQueueContext {
  return queue?.kind === "user-playlist" || queue?.kind === "channel-playlist" || queue?.kind === "watchlist";
}

export function playlistDownloadContext(playlistId: string | undefined, queue: PlaybackQueueContext | null) {
  if (playlistId) return { kind: "channel-playlist" as const, playlistId };
  if (queue?.kind === "user-playlist") return { kind: "user-playlist" as const, playlistUuid: queue.playlistUuid };
  if (queue?.kind === "channel-playlist") return { kind: "channel-playlist" as const, playlistId: queue.playlistId };
  return undefined;
}

/** Queues downloads of the next `count` videos of the playlist or Watch later list being watched. */
export function usePlaylistDownloadPrefetch({ count, currentVideoId, direction, playlistId, routeUpcomingIds, queue }: {
  count: number;
  currentVideoId: string | undefined;
  direction: "oldest" | "newest";
  playlistId?: string;
  /** Upcoming videos of a playlist opened by its route, nearest first. */
  routeUpcomingIds: string[];
  queue: PlaybackQueueContext | null;
}) {
  const requestedRef = useRef(new Set<string>());
  const routeUpcoming = routeUpcomingIds.join(",");
  useEffect(() => {
    if (count < 1 || !currentVideoId) return;
    const upcomingQueue = isPrefetchQueue(queue) ? queue : null;
    if (!playlistId && !upcomingQueue) return;
    const context = playlistDownloadContext(playlistId, queue);
    const source = context ? ("playlistId" in context ? context.playlistId : context.playlistUuid) : "watchlist";
    let cancelled = false;
    void (async () => {
      const ids = playlistId
        ? routeUpcoming.split(",").filter(Boolean)
        : (await api.playbackUpcoming(currentVideoId, direction, upcomingQueue!, count)).video_ids;
      // One at a time, so the nearest video is first in the download queue.
      for (const id of ids) {
        if (cancelled) return;
        const key = `${source}:${id}`;
        if (id.startsWith("local:") || requestedRef.current.has(key)) continue;
        requestedRef.current.add(key);
        await api.requestDownload(id, false, false, context).catch(() => {});
      }
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [count, currentVideoId, direction, playlistId, queue, routeUpcoming]);
}
