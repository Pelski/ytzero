import { describe, expect, test } from "bun:test";
import { img, NO_VIDEO_THUMBNAIL, videoThumbnail, youtubeThumbnailFallback } from "./img";

describe("image proxy URLs", () => {
  test("keeps the existing proxy URL for ordinary callers", () => {
    expect(img("https://i.ytimg.com/vi/example/hqdefault.jpg"))
      .toBe("/api/img?u=https%3A%2F%2Fi.ytimg.com%2Fvi%2Fexample%2Fhqdefault.jpg");
  });

  test("can ask the proxy to expose a cache miss as an image error", () => {
    expect(img("https://i.ytimg.com/vi/example/oardefault.jpg", { onMiss: "error" }))
      .toBe("/api/img?u=https%3A%2F%2Fi.ytimg.com%2Fvi%2Fexample%2Foardefault.jpg&onMiss=error");
  });

  test("does not append proxy options to local image paths", () => {
    expect(img("/assets/poster.jpg", { onMiss: "error" })).toBe("/assets/poster.jpg");
  });

  test("asks YouTube for channel avatars no larger than the UI draws them", () => {
    const proxied = (url: string) => decodeURIComponent(img(url).slice("/api/img?u=".length));
    expect(proxied("https://yt3.googleusercontent.com/abc=s900-c-k-c0x00ffffff-no-rj"))
      .toBe("https://yt3.googleusercontent.com/abc=s176-c-k-c0x00ffffff-no-rj");
    expect(proxied("https://yt3.ggpht.com/ytc/abc=s800")).toBe("https://yt3.ggpht.com/ytc/abc=s176");
    expect(proxied("https://yt3.googleusercontent.com/abc=s88-c-k")).toBe("https://yt3.googleusercontent.com/abc=s88-c-k");
    // Banners use width parameters and keep their resolution.
    expect(proxied("https://yt3.googleusercontent.com/banner=w2560-fcrop64=1")).toBe("https://yt3.googleusercontent.com/banner=w2560-fcrop64=1");
  });
});

describe("video thumbnail placeholders", () => {
  test("uses the bundled placeholder only when a video has no thumbnail", () => {
    expect(videoThumbnail("")).toBe(NO_VIDEO_THUMBNAIL);
    expect(videoThumbnail(null)).toBe(NO_VIDEO_THUMBNAIL);
    expect(videoThumbnail("/assets/video.jpg")).toBe("/assets/video.jpg");
  });

  test("still proxies remote video thumbnails", () => {
    expect(videoThumbnail("https://i.ytimg.com/vi/example/hqdefault.jpg"))
      .toBe("/api/img?u=https%3A%2F%2Fi.ytimg.com%2Fvi%2Fexample%2Fhqdefault.jpg");
  });
});

describe("YouTube thumbnail fallback URLs", () => {
  for (const url of [
    "https://i.ytimg.com/vi/video-id/maxresdefault.jpg",
    "https://i2.ytimg.com/vi/video-id/sddefault.jpg",
    "https://i4.ytimg.com/vi_webp/video-id/hqdefault.webp",
    "https://img.youtube.com/vi/video-id/0.jpg",
  ]) {
    test(`extracts the video ID from ${url}`, () => {
      expect(youtubeThumbnailFallback(url)).toBe("https://i.ytimg.com/vi/video-id/hqdefault.jpg");
    });
  }

  test("extracts the video ID from a proxied thumbnail URL", () => {
    expect(youtubeThumbnailFallback(img("https://i.ytimg.com/vi/video-id/maxresdefault.jpg")))
      .toBe("https://i.ytimg.com/vi/video-id/hqdefault.jpg");
  });

  test("ignores unsupported image hosts", () => {
    expect(youtubeThumbnailFallback("https://example.com/vi/video-id/maxresdefault.jpg")).toBe(null);
  });

  test("ignores unsupported YouTube thumbnail paths", () => {
    expect(youtubeThumbnailFallback("https://i.ytimg.com/an_image/video-id.jpg")).toBe(null);
  });
});
