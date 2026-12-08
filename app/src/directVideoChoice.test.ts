import { describe, expect, test } from "bun:test";
import {
  directAudioTracks,
  directQualityId,
  directVideoQualities,
  parseDirectChoice,
  sourcesForChoice,
  type DirectVideoChoiceSources,
  type DirectVideoMediaSource,
} from "./directVideoChoice";

const headers = { "User-Agent": "test" } as DirectVideoMediaSource["httpHeaders"];

function video(formatId: string, codec: string, width: number, height: number, fps = 30, bitrate = 1_000_000): DirectVideoMediaSource {
  return { formatId, url: `https://r1.googlevideo.com/${formatId}`, expiresAt: 5_000, codec, width, height, fps, bitrate, channels: null, httpHeaders: headers, language: null, originalLanguage: false };
}

function audio(formatId: string, language: string | null, original = false): DirectVideoMediaSource {
  return { formatId, url: `https://r1.googlevideo.com/${formatId}`, expiresAt: 4_000, codec: "mp4a.40.2", width: null, height: null, fps: null, bitrate: 128_000, channels: 2, httpHeaders: headers, language, originalLanguage: original };
}

describe("direct stream quality choices", () => {
  test("q accepts a quality, an audio language, or both, and nothing else", () => {
    for (const valid of ["1080-avc1", "2160-av01", "144-avc1", "92-avc1", "~de", "~pt-BR", "~zh-Hans", "1080-avc1~en-US"]) {
      expect(parseDirectChoice(valid)).toEqual({ kind: "ok", choice: valid });
    }
    expect(parseDirectChoice(undefined)).toEqual({ kind: "ok", choice: null });
    for (const invalid of ["", "auto", "1080", "1080-vp9", "avc1", "~", "~d", "1080-avc1~", "1080-avc1 ~de", "../1080-avc1", "~de~fr"]) {
      expect(parseDirectChoice(invalid)).toEqual({ kind: "invalid" });
    }
  });

  test("the menu lists the best format of each height and codec, tallest first, portrait by its short side", () => {
    const alternatives = [
      video("a", "avc1.640028", 1920, 1080, 30, 3_000_000),
      video("b", "avc1.64002a", 1920, 1080, 60, 4_000_000),
      video("c", "av01.0.08M.08", 1920, 1080),
      video("d", "av01.0.12M.08", 2560, 1440),
      video("portrait", "avc1.640028", 1080, 1920),
      video("short", "avc1.4d401f", 640, 360),
    ];
    const qualities = directVideoQualities(alternatives);
    expect(qualities.map(({ id, resolution, fps, codec }) => ({ id, resolution, fps, codec }))).toEqual([
      { id: "1440-av01", resolution: 1440, fps: 30, codec: "av01" },
      // 1080x1920 is a "1080p" video: the 60 fps landscape format is the best avc1 entry for that name.
      { id: "1080-avc1", resolution: 1080, fps: 60, codec: "avc1" },
      { id: "1080-av01", resolution: 1080, fps: 30, codec: "av01" },
      { id: "360-avc1", resolution: 360, fps: 30, codec: "avc1" },
    ]);
    expect(qualities[0]!.codecs).toBe("av01.0.12M.08");
    expect(directQualityId(alternatives[4]!)).toBe("1080-avc1");
  });

  test("audio tracks appear only for videos with at least two languages and flag the default", () => {
    const original = audio("en", "en-US", true);
    const dub = audio("de", "de-DE");
    const sources = { video: video("v", "avc1.640028", 1920, 1080), audio: dub, expiresAt: 1, alternatives: [], audioAlternatives: [original, dub] } satisfies DirectVideoChoiceSources;
    expect(directAudioTracks(sources)).toEqual([
      { id: "en-US", original: true, default: false },
      { id: "de-DE", original: false, default: true },
    ]);
    expect(directAudioTracks({ ...sources, audioAlternatives: [original] })).toEqual([]);
  });

  test("a choice swaps only the parts it names and reports a missing format as null", () => {
    const defaults = { video: video("v137", "avc1.640028", 1920, 1080), audio: audio("a-en", "en-US", true), expiresAt: 5_000 };
    const sources: DirectVideoChoiceSources = {
      ...defaults,
      alternatives: [video("v137", "avc1.640028", 1920, 1080), video("v400", "av01.0.12M.08", 2560, 1440)],
      audioAlternatives: [audio("a-en", "en-US", true), audio("a-de", "de-DE")],
    };
    expect(sourcesForChoice(sources, null)).toBe(sources);
    expect(sourcesForChoice(sources, "1440-av01")?.video.formatId).toBe("v400");
    expect(sourcesForChoice(sources, "1440-av01")?.audio.formatId).toBe("a-en");
    expect(sourcesForChoice(sources, "~de-DE")?.video.formatId).toBe("v137");
    const both = sourcesForChoice(sources, "1440-av01~de-DE");
    expect([both?.video.formatId, both?.audio.formatId]).toEqual(["v400", "a-de"]);
    expect(both?.expiresAt).toBe(4_000);
    expect(sourcesForChoice(sources, "2160-av01")).toBeNull();
    expect(sourcesForChoice(sources, "~fr")).toBeNull();
  });
});
