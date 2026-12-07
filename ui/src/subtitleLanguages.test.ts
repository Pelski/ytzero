import { describe, expect, test } from "bun:test";
import { preferredSubtitle } from "./subtitleLanguages";

describe("subtitle language preference", () => {
  const tracks = [{ lang: "id" }, { lang: "fr-FR" }, { lang: "fr-CA" }];

  test("prefers exact language over another region", () => {
    expect(preferredSubtitle(tracks, "fr-CA")?.lang).toBe("fr-CA");
  });

  test("prefers a matching region over the first unrelated language", () => {
    expect(preferredSubtitle(tracks, "fr")?.lang).toBe("fr-FR");
    expect(preferredSubtitle(tracks, "de")).toBe(undefined);
  });
});
