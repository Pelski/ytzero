import { describe, expect, test } from "bun:test";
import type { VideoComment } from "../../youtubeComments";
import {
  channelFromRow,
  channelFromSearchResult,
  commentsFrom,
  escapeHtml,
  subscriberCount,
  videoFromRow,
  videoFromSearchResult,
  videoThumbnails,
} from "./shapes";

describe("Invidious shapes", () => {
  test("a library row decodes: numeric length, channel id and thumbnails always present", () => {
    const video = videoFromRow({
      video_id: "abcdefghijk", title: "T", channel_id: "UCx", channel_title: "Chan", duration: "1:02:03",
      published_at: "2026-01-02T03:04:05Z", live_status: "none", views: 5, likes: null,
    });
    expect(video).toMatchObject({
      type: "video", videoId: "abcdefghijk", author: "Chan", authorId: "UCx", authorUrl: "/channel/UCx",
      lengthSeconds: 3723, published: Date.UTC(2026, 0, 2, 3, 4, 5) / 1000, viewCount: 5, liveNow: false, isUpcoming: false,
    });
    expect(video).not.toHaveProperty("likeCount");
    expect(video.videoThumbnails.length).toBeGreaterThan(0);
  });

  test("an unknown duration is zero and a missing channel is an empty string, never absent", () => {
    const video = videoFromRow({ video_id: "abcdefghijk", title: "T", channel_id: "", duration: null });
    expect(video.lengthSeconds).toBe(0);
    expect(video.authorId).toBe("");
    const result = videoFromSearchResult({
      videoId: "abcdefghijk", title: "T", thumbnail: "", duration: "", channelId: "", channelTitle: "C",
      channelAvatar: null, viewCount: null, published: { value: 1, unit: "day" },
    }, new Date("2026-01-10T00:00:00Z"));
    expect(result.lengthSeconds).toBe(0);
    expect(result.authorId).toBe("");
    expect(result.publishedText).toBe("1 day ago");
    expect(result.published).toBe(Date.UTC(2026, 0, 9) / 1000);
  });

  test("a stored thumbnail takes the first slot without duplicating a derived one", () => {
    expect(videoThumbnails("abcdefghijk", "https://example.test/x.jpg")[0].url).toBe("https://example.test/x.jpg");
    const derived = "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg";
    const list = videoThumbnails("abcdefghijk", derived);
    expect(list[0].url).toBe(derived);
    expect(list.filter((thumbnail) => thumbnail.url === derived)).toHaveLength(1);
  });

  test("subscriber text becomes an integer of the right magnitude", () => {
    expect(subscriberCount("1.2M subscribers")).toBe(1_200_000);
    expect(subscriberCount("12 k abonnés")).toBe(12_000);
    expect(subscriberCount("1,5 M")).toBe(1_500_000);
    expect(subscriberCount(null)).toBe(0);
    expect(channelFromRow({ channel_id: "UCx", title: "T", subscriber_count: "3K subscribers" }).subCount).toBe(3000);
    expect(channelFromSearchResult({ channelId: "UCx", title: "T", thumbnail: "", handle: "", subscriberCount: "2K", videoCount: "1,234 videos" })).toMatchObject({ subCount: 2000, videoCount: 1234 });
  });

  test("a custom channel title wins over the scraped one", () => {
    expect(channelFromRow({ channel_id: "UCx", title: "Scraped", custom_title: "Mine" }).author).toBe("Mine");
  });

  test("comments are top-level with reply counts, and markup is escaped for clients", () => {
    const base: VideoComment = {
      id: "a", parent: "root", text: "<b>hi</b>\nthere", author: "A", authorId: "UCa", authorUrl: null, authorThumbnail: null,
      timestamp: null, timeText: null, likeCount: 2, isPinned: false, isFavorited: false, authorIsUploader: false,
    };
    const result = commentsFrom([base, { ...base, id: "b", parent: "a", text: "reply" }]);
    expect(result.commentCount).toBe(2);
    expect(result.comments).toHaveLength(1);
    expect(result.comments[0].replies).toEqual({ replyCount: 1, continuation: "" });
    expect(result.comments[0].contentHtml).toBe("&lt;b&gt;hi&lt;/b&gt;<br>there");
    expect(escapeHtml(`"&"`)).toBe("&quot;&amp;&quot;");
  });
});
