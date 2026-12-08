import { describe, expect, test } from "bun:test";
import { parseChannelPlaylistsHtml, playlistContinuationBody, playlistContinuationToken, playlistVideoFromLockup } from "./youtube";

describe("YouTube playlist view models", () => {
  test("parses current video lockups", () => {
    const video = playlistVideoFromLockup({
      contentId: "video123",
      contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
      contentImage: { thumbnailViewModel: { image: { sources: [{ url: "small" }, { url: "large" }] }, overlays: [{ thumbnailBadgeViewModel: { text: "12:34" } }] } },
      metadata: { lockupMetadataViewModel: {
        title: { content: "Title &amp; more" },
        metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: {
          content: "Creator",
          commandRuns: [{ onTap: { innertubeCommand: { browseEndpoint: { browseId: "UCcreator" } } } }],
        } }] }] } },
      } },
      rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { index: 4 } } } } },
    }, 1);
    expect(video).toEqual({
      videoId: "video123", title: "Title & more", thumbnail: "large",
      channelTitle: "Creator", channelId: "UCcreator", duration: "12:34", index: 5,
    });
  });

  test("reads current continuation view models", () => {
    expect(playlistContinuationToken({
      continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token: "next-page" } } } },
    })).toBe("next-page");
  });

  test("uses the resolved language for continuations without changing result region", () => {
    expect(playlistContinuationBody("next-page", "1.0", "fr")).toEqual({
      context: { client: { clientName: "WEB", clientVersion: "1.0", hl: "fr", gl: "US" } },
      continuation: "next-page",
    });
  });
});

describe("channel podcast lockups", () => {
  test("lists podcast lockups next to ordinary playlists", () => {
    const lockup = (id: string, type: string, title: string) => ({
      contentId: id, contentType: type,
      metadata: { lockupMetadataViewModel: { title: { content: title } } },
    });
    const html = `ytInitialData = ${JSON.stringify({ items: [
      { lockupViewModel: lockup("PLplain", "LOCKUP_CONTENT_TYPE_PLAYLIST", "Plain") },
      { lockupViewModel: lockup("PLpodcast", "LOCKUP_CONTENT_TYPE_PODCAST", "Podcast") },
      { lockupViewModel: lockup("vid", "LOCKUP_CONTENT_TYPE_VIDEO", "Video") },
    ] })};`;
    expect(parseChannelPlaylistsHtml(html).map((playlist) => playlist.playlistId)).toEqual(["PLplain", "PLpodcast"]);
  });
});
