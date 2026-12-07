import { describe, expect, test } from "bun:test";
import { formatPublishedAgo, formatTimeAgo } from "./i18n";
import { localeFormats } from "./i18n/localeFormats";

describe("relative time formatting", () => {
  test("omits malformed timestamps instead of throwing during card rendering", () => {
    expect(formatTimeAgo("not-a-timestamp", "en")).toBe("");
    expect(formatTimeAgo(" ", "pl")).toBe("");
  });

  test("omits non-finite pre-parsed relative values", () => {
    expect(formatPublishedAgo({ value: Number.NaN, unit: "day" }, "en")).toBe("");
    expect(formatPublishedAgo({ value: Number.POSITIVE_INFINITY, unit: "year" }, "de")).toBe("");
  });

  test("uses calendar months and never formats a zero-year anniversary gap", () => {
    const now = new Date("2026-08-18T12:00:00Z");
    expect(formatTimeAgo("2025-08-20T12:00:00Z", "en", now)).toBe(
      new Intl.RelativeTimeFormat("en", { numeric: "always", style: "short" }).format(-11, "month"),
    );
    expect(formatTimeAgo("2025-08-18T12:00:00Z", "en", now)).toBe(
      new Intl.RelativeTimeFormat("en", { numeric: "always", style: "short" }).format(-1, "year"),
    );
    expect(formatTimeAgo("2026-01-15T12:00:00Z", "en", now)).toBe(
      new Intl.RelativeTimeFormat("en", { numeric: "always", style: "short" }).format(-7, "month"),
    );
  });

  test("uses one month for thirty days inside an incomplete calendar month", () => {
    const now = new Date("2026-02-14T12:00:00Z");
    expect(formatTimeAgo("2026-01-15T12:00:00Z", "en", now)).toBe(
      new Intl.RelativeTimeFormat("en", { numeric: "always", style: "short" }).format(-1, "month"),
    );
  });
});

test("supports plural rules for the expanded language catalogue", () => {
  expect(localeFormats.fr.videoCount(1).includes("vidéo")).toBe(true);
  expect(localeFormats.es.videoCount(2).includes("vídeos")).toBe(true);
  expect(localeFormats["pt-BR"].videoCount(5).includes("vídeos")).toBe(true);
  expect(localeFormats.ru.videoCount(2).includes("видео")).toBe(true);
  expect(localeFormats.ja.videoCount(3).includes("動画")).toBe(true);
});
