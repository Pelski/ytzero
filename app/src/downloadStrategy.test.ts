import { describe, expect, test } from "bun:test";
import { downloadCookieAttempts, downloadFormat, recordDownloadAttempt, renderDownloadOutputTemplate, resetDownloadAttemptPreferences } from "./downloadStrategy";
import { dubbedAudioLanguage } from "../../shared/audioTrackPreference";
import { afterEach } from "bun:test";

afterEach(() => resetDownloadAttemptPreferences());

describe("download strategy", () => {
  test("caps every format fallback at the selected quality", () => {
    expect(downloadFormat("1080")).toBe(
      "bestvideo[height<=1080]+bestaudio/bestvideo*[height<=1080]/best[height<=1080]",
    );
  });

  test("keeps all best-quality fallbacks uncapped", () => {
    expect(downloadFormat("best")).toBe("bestvideo+bestaudio/bestvideo*/best");
  });

  test("uses only H.264 and AAC and caps old-device downloads at 1080p", () => {
    expect(downloadFormat("best", true)).toBe(
      "bestvideo[vcodec^=avc1][height<=1080]+bestaudio[acodec^=mp4a]/best[ext=mp4][vcodec^=avc1][acodec^=mp4a][height<=1080]",
    );
    expect(downloadFormat("720", true)).toContain("[height<=720]");
  });
  test("prefers a regional dub without losing the original and progressive fallbacks", () => {
    expect(downloadFormat("720", false, "fr")).toBe(
      "bestvideo[height<=720]+bestaudio[language^=fr]/bestvideo[height<=720]+bestaudio/bestvideo*[height<=720]/best[height<=720]",
    );
    expect(downloadFormat("best", true, "pt")).toBe(
      "bestvideo[vcodec^=avc1][height<=1080]+bestaudio[acodec^=mp4a][language^=pt]/bestvideo[vcodec^=avc1][height<=1080]+bestaudio[acodec^=mp4a]/best[ext=mp4][vcodec^=avc1][acodec^=mp4a][height<=1080]",
    );
  });

  test("keeps the original audio when the profile prefers it over a dub", () => {
    expect(dubbedAudioLanguage("original", "es")).toBeNull();
    expect(dubbedAudioLanguage("dubbed", "pt-BR")).toBe("pt");
    // Unknown or missing values keep the dub-in-my-language behaviour.
    expect(dubbedAudioLanguage(null, "fr")).toBe("fr");
    expect(downloadFormat("720", false, dubbedAudioLanguage("original", "es"))).toBe(
      "bestvideo[height<=720]+bestaudio/bestvideo*[height<=720]/best[height<=720]",
    );
  });

  test("tries public extraction before configured cookies", () => {
    expect(downloadCookieAttempts(true)).toEqual([false, true]);
    expect(downloadCookieAttempts(false)).toEqual([false]);
  });

  test("prefers cookies only after they rescue an anonymous address refusal", () => {
    expect(downloadCookieAttempts(true, 1, 0)).toEqual([false, true]);
    recordDownloadAttempt(1, true, true, true, 0);
    expect(downloadCookieAttempts(true, 1, 1)).toEqual([true, false]);
    expect(downloadCookieAttempts(true, 2, 1)).toEqual([false, true]);
    recordDownloadAttempt(1, false, true, false, 1);
    expect(downloadCookieAttempts(true, 1, 2)).toEqual([false, true]);
  });

  test("renders playlist context only when the download supplies it", () => {
    const template = "{playlist}/{date} - {title} [{id}]";
    const base = { id: "abc123", date: "2026-07-27", title: "Episode", playlist: "Season 1" };
    expect(renderDownloadOutputTemplate(template, base, "abc123")).toBe("Season 1/2026-07-27 - Episode [abc123]");
    expect(renderDownloadOutputTemplate(template, { ...base, playlist: "" }, "abc123")).toBe("2026-07-27 - Episode [abc123]");
  });

  test("keeps Unicode filenames readable and replaces unsafe punctuation cleanly", () => {
    expect(renderDownloadOutputTemplate(
      "{title}-{id}",
      { title: "Radny | Świat według Kiepskich: AC/DC?", id: "kDELi-mhCSc" },
      "kDELi-mhCSc",
    )).toBe("Radny - Świat według Kiepskich - AC - DC-kDELi-mhCSc");
  });
});
