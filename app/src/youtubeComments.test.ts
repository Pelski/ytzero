import { describe, expect, test } from "bun:test";
import { classifyVideoCommentsError, createVideoCommentsFetcher, normalizeVideoComments, validYouTubeVideoId, videoCommentsExtractorArgs } from "./youtubeComments";
import { ytdlpCommand } from "./downloadConfig";
import { nextWatchCommentsLimit, normalizeWatchCommentsLimit } from "../../shared/watchComments";

describe("YouTube comments", () => {
  test("the shared player-client exclusion merges into the comments extractor args instead of replacing them", () => {
    const command = ytdlpCommand(1, ["--write-comments", "--extractor-args", videoCommentsExtractorArgs("top", 100), "url"]);
    const values = command.flatMap((arg, index) => command[index - 1] === "--extractor-args" ? [arg] : []).filter((arg) => arg.startsWith("youtube:"));
    expect(values).toEqual(["youtube:comment_sort=top;max_comments=100,all,all,all,all;player_client=default,-tv_samsung"]);
  });

  test("normalizes yt-dlp comment fields and drops unusable entries", () => {
    expect(normalizeVideoComments([
      {
        id: "c1",
        parent: "root",
        text: "A useful comment",
        author: "Viewer",
        author_id: "UC1",
        author_url: "https://www.youtube.com/channel/UC1",
        author_thumbnail: "https://yt3.ggpht.com/avatar",
        timestamp: 1_700_000_000,
        time_text: "2 years ago",
        like_count: 12.8,
        is_pinned: true,
        is_favorited: true,
        author_is_uploader: true,
      },
      { id: "empty", text: "" },
      null,
    ])).toEqual([{
      id: "c1",
      parent: "root",
      text: "A useful comment",
      author: "Viewer",
      authorId: "UC1",
      authorUrl: "https://www.youtube.com/channel/UC1",
      authorThumbnail: "https://yt3.ggpht.com/avatar",
      timestamp: 1_700_000_000,
      timeText: "2 years ago",
      likeCount: 12,
      isPinned: true,
      isFavorited: true,
      authorIsUploader: true,
    }]);
  });

  test("accepts YouTube ids without accepting URLs or shell input", () => {
    expect(validYouTubeVideoId("dQw4w9WgXcQ")).toBe(true);
    expect(validYouTubeVideoId("https://youtube.com/watch?v=dQw4w9WgXcQ")).toBe(false);
    expect(validYouTubeVideoId("abc;touch-x")).toBe(false);
  });

  test("asks yt-dlp for the requested total without truncating reply depth", () => {
    expect(videoCommentsExtractorArgs("top", 100)).toBe("youtube:comment_sort=top;max_comments=100,all,all,all,all");
    expect(videoCommentsExtractorArgs("new", 1000)).toBe("youtube:comment_sort=new;max_comments=1000,all,all,all,all");
    expect(normalizeVideoComments(Array.from({ length: 1_001 }, (_, index) => ({ id: `c${index}`, text: "Comment" }))).length).toBe(1_000);
  });

  test("limits default to 100, reject nonsense, and Load more doubles up to 1000", () => {
    expect(normalizeWatchCommentsLimit(undefined)).toBe(100);
    expect(normalizeWatchCommentsLimit("abc")).toBe(100);
    expect(normalizeWatchCommentsLimit("0")).toBe(100);
    expect(normalizeWatchCommentsLimit("5000")).toBe(100);
    expect(normalizeWatchCommentsLimit("250")).toBe(250);
    expect([100, 200, 400, 800, 1000].map(nextWatchCommentsLimit)).toEqual([200, 400, 800, 1000, 1000]);
  });

  test("keeps successful results in memory for five minutes and supports refresh", async () => {
    let clock = 1_700_000_000_000;
    let calls = 0;
    const fetch = createVideoCommentsFetcher(async () => { calls += 1; return { comments: normalizeVideoComments([{ id: "c1", text: "Cached" }]), hasMore: false }; }, () => clock);

    expect((await fetch("dQw4w9WgXcQ", "top", 100)).cached).toBe(false);
    expect((await fetch("dQw4w9WgXcQ", "top", 100)).cached).toBe(true);
    expect(calls).toBe(1);

    await fetch("dQw4w9WgXcQ", "top", 100, true);
    expect(calls).toBe(2);

    clock += 5 * 60_000 + 1;
    expect((await fetch("dQw4w9WgXcQ", "top", 100)).cached).toBe(false);
    expect(calls).toBe(3);
  });

  test("caches each sort and limit independently and reports whether more may exist", async () => {
    const calls: string[] = [];
    const fetch = createVideoCommentsFetcher(async (_id, sort, limit) => {
      calls.push(`${sort}:${limit}`);
      return { comments: normalizeVideoComments([{ id: sort, text: sort }]), hasMore: limit < 200 };
    });

    const first = await fetch("dQw4w9WgXcQ", "top", 100);
    expect(first.comments[0]?.id).toBe("top");
    expect(first).toMatchObject({ limit: 100, hasMore: true });
    expect(await fetch("dQw4w9WgXcQ", "top", 200)).toMatchObject({ limit: 200, hasMore: false, cached: false });
    expect((await fetch("dQw4w9WgXcQ", "new", 100)).comments[0]?.id).toBe("new");
    expect((await fetch("dQw4w9WgXcQ", "top", 100)).cached).toBe(true);
    expect(calls).toEqual(["top:100", "top:200", "new:100"]);
  });

  test("classifies friendly failure states while retaining safe details", () => {
    expect(classifyVideoCommentsError("ERROR: Comments are turned off").code).toBe("comments_disabled");
    expect(classifyVideoCommentsError("HTTP Error 429: Too Many Requests").code).toBe("rate_limited");
    expect(classifyVideoCommentsError("yt-dlp executable not found").code).toBe("ytdlp_missing");
    expect(classifyVideoCommentsError("Sign in to confirm your age").code).toBe("login_required");
    expect(classifyVideoCommentsError("process terminated", true).code).toBe("timeout");
    expect(classifyVideoCommentsError("failed at /Users/person/private/file").detail).not.toContain("/Users/person");
  });
});
