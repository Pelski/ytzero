import { describe, expect, test } from "bun:test";
import {
  activeAudioTrack,
  activeQuality,
  browserCanPlay,
  choiceQuery,
  hasCodecChoice,
  qualityLabel,
  qualityRows,
  withStreamChoice,
  type DirectQuality,
  type DirectStreamOptions,
} from "./playerQuality";

const entry = (resolution: number, codec: "avc1" | "av01", fps = 30): DirectQuality => ({
  id: `${resolution}-${codec}`, resolution, fps, codec, codecs: codec === "av01" ? "av01.0.08M.08" : "avc1.640028",
});
const everything = [entry(2160, "av01", 60), entry(1440, "av01"), entry(1080, "avc1", 60), entry(1080, "av01"), entry(720, "avc1"), entry(720, "av01")];
const anything = () => true;

describe("direct stream choice", () => {
  test("the default stream keeps the plain address; a choice adds q", () => {
    const src = "/api/videos/abc/direct-hls/index.m3u8";
    expect(withStreamChoice(src, { quality: null, audio: null })).toBe(src);
    expect(choiceQuery({ quality: null, audio: null })).toBe(null);
    expect(withStreamChoice(src, { quality: "1440-av01", audio: null })).toBe(`${src}?q=1440-av01`);
    expect(withStreamChoice(src, { quality: null, audio: "de-DE" })).toBe(`${src}?q=${encodeURIComponent("~de-DE")}`);
    expect(choiceQuery({ quality: "1080-avc1", audio: "pt-BR" })).toBe("1080-avc1~pt-BR");
    expect(withStreamChoice(`${src}?t=1`, { quality: "720-avc1", audio: null })).toBe(`${src}?t=1&q=720-avc1`);
  });

  test("labels show the frame rate above 30 and 4K", () => {
    expect(qualityLabel(entry(1080, "avc1", 30))).toBe("1080p");
    expect(qualityLabel(entry(1080, "avc1", 60))).toBe("1080p60");
    expect(qualityLabel(entry(2160, "av01", 60))).toBe("2160p60 4K");
    expect(qualityLabel(entry(2160, "av01", 24))).toBe("2160p 4K");
  });

  test("one row per resolution, tallest first, H.264 unless AV1 is preferred or the only codec", () => {
    expect(qualityRows(everything, { preferAv1: false, canPlay: anything }).map((row) => row.id))
      .toEqual(["2160-av01", "1440-av01", "1080-avc1", "720-avc1"]);
    expect(qualityRows(everything, { preferAv1: true, canPlay: anything }).map((row) => row.id))
      .toEqual(["2160-av01", "1440-av01", "1080-av01", "720-av01"]);
  });

  test("a codec the browser cannot decode never gets a row, and its resolution falls back to the other codec", () => {
    const noAv1 = (quality: DirectQuality) => quality.codec !== "av01";
    expect(qualityRows(everything, { preferAv1: true, canPlay: noAv1 }).map((row) => row.id)).toEqual(["1080-avc1", "720-avc1"]);
    expect(qualityRows(everything, { preferAv1: false, canPlay: () => false })).toEqual([]);
  });

  test("the codec preference only matters when a resolution has both codecs", () => {
    expect(hasCodecChoice(everything, anything)).toBe(true);
    expect(hasCodecChoice([entry(2160, "av01"), entry(1440, "av01"), entry(1080, "avc1")], anything)).toBe(false);
    expect(hasCodecChoice(everything, (quality) => quality.codec === "avc1")).toBe(false);
  });

  test("the playing quality and audio track fall back to the stream's defaults", () => {
    const options: DirectStreamOptions = {
      qualities: everything,
      defaultQuality: "1080-avc1",
      audioTracks: [{ id: "en-US", original: true, default: false }, { id: "de-DE", original: false, default: true }],
    };
    expect(activeQuality(options, { quality: null, audio: null })?.id).toBe("1080-avc1");
    expect(activeQuality(options, { quality: "1440-av01", audio: null })?.id).toBe("1440-av01");
    expect(activeQuality(options, { quality: "999-av01", audio: null })).toBe(null);
    expect(activeQuality(null, { quality: null, audio: null })).toBe(null);
    expect(activeAudioTrack(options, { quality: null, audio: null })).toBe("de-DE");
    expect(activeAudioTrack(options, { quality: null, audio: "en-US" })).toBe("en-US");
    expect(activeAudioTrack({ ...options, audioTracks: [options.audioTracks[0]!] }, { quality: null, audio: null })).toBe(null);
  });

  test("hls.js playback asks Media Source Extensions; native HLS asks canPlayType", () => {
    const av1 = entry(1080, "av01");
    const mediaSource = { isTypeSupported: (type: string) => type.includes("avc1") };
    expect(browserCanPlay(av1, { nativeHls: false, mediaSource, canPlayType: () => "probably" })).toBe(false);
    expect(browserCanPlay(entry(1080, "avc1"), { nativeHls: false, mediaSource, canPlayType: () => "" })).toBe(true);
    expect(browserCanPlay(av1, { nativeHls: true, mediaSource, canPlayType: (type) => type.includes("av01") ? "maybe" : "" })).toBe(true);
    expect(browserCanPlay(av1, { nativeHls: false, mediaSource: null, canPlayType: () => "" })).toBe(false);
  });
});
